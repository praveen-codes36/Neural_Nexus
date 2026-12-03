import io
import zipfile

from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academic import Student


def _setup_import_actors(client: TestClient) -> dict[str, str]:
    client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "admin@uni.edu",
            "full_name": "Admin",
            "password": "StrongPassword!1234",
        },
    )
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@uni.edu", "password": "StrongPassword!1234"},
    ).json()["access_token"]
    admin_hdr = {"Authorization": f"Bearer {admin_tok}"}

    cse = client.post(
        "/api/v1/departments", headers=admin_hdr, json={"code": "CSE", "name": "CS"}
    ).json()
    client.post("/api/v1/departments", headers=admin_hdr, json={"code": "ECE", "name": "EC"}).json()
    client.post(
        "/api/v1/semesters",
        headers=admin_hdr,
        json={
            "code": "FALL2026",
            "name": "Fall 2026",
            "start_date": "2026-12-01",
            "end_date": "2026-12-20",
        },
    )

    tokens: dict[str, str] = {"SUPER_ADMIN": admin_tok}
    for role, depts in [
        ("DEPT_COORDINATOR", [cse["id"]]),
        ("STUDENT", []),
    ]:
        email = f"{role.lower()}@uni.edu"
        client.post(
            "/api/v1/users",
            headers=admin_hdr,
            json={
                "email": email,
                "full_name": role,
                "password": "RolePassword!1234",
                "role_name": role,
                "department_ids": depts,
            },
        )
        tok = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "RolePassword!1234"},
        ).json()["access_token"]
        tokens[role] = tok
    return tokens


def test_malicious_uploads_rejected(client: TestClient) -> None:
    tokens = _setup_import_actors(client)
    hdr = {"Authorization": f"Bearer {tokens['SUPER_ADMIN']}"}

    # Unsupported extension
    bad_ext = client.post(
        "/api/v1/imports/students",
        headers=hdr,
        files={"file": ("evil.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400
    assert bad_ext.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    # Invalid UTF-8 CSV
    bad_utf8 = client.post(
        "/api/v1/imports/students",
        headers=hdr,
        files={"file": ("students.csv", b"\xff\xfe\x00\x00", "text/csv")},
    )
    assert bad_utf8.status_code == 400
    assert bad_utf8.json()["error"]["code"] == "INVALID_ENCODING"

    # Malicious XXE inside XLSX archive
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a/>',
        )
    xxe_xlsx = client.post(
        "/api/v1/imports/students",
        headers=hdr,
        files={
            "file": (
                "evil.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert xxe_xlsx.status_code == 400
    assert xxe_xlsx.json()["error"]["code"] == "MALICIOUS_OR_CORRUPT_XLSX"


def test_import_rollback_on_formula_injection_and_scope_violation(
    client: TestClient, test_db_session: Session
) -> None:
    tokens = _setup_import_actors(client)
    dept_hdr = {"Authorization": f"Bearer {tokens['DEPT_COORDINATOR']}"}

    # Row 1 valid CSE, Row 2 formula injection -> entire batch must roll back
    csv_formula = (
        b"roll_number,full_name,department_code,semester_code\n"
        b"CSE100,Valid Student,CSE,FALL2026\n"
        b"CSE101,=CMD|' /C calc'!A0,CSE,FALL2026\n"
    )
    res1 = client.post(
        "/api/v1/imports/students",
        headers=dept_hdr,
        files={"file": ("students.csv", csv_formula, "text/csv")},
    )
    assert res1.status_code == 201
    assert res1.json()["status"] == "FAILED"
    assert res1.json()["imported_rows"] == 0
    assert test_db_session.scalars(select(Student)).all() == []

    # Row 1 valid CSE, Row 2 out-of-scope ECE -> entire batch must roll back
    csv_scope = (
        b"roll_number,full_name,department_code,semester_code\n"
        b"CSE100,Valid Student,CSE,FALL2026\n"
        b"ECE100,Out Of Scope,ECE,FALL2026\n"
    )
    res2 = client.post(
        "/api/v1/imports/students",
        headers=dept_hdr,
        files={"file": ("students.csv", csv_scope, "text/csv")},
    )
    assert res2.status_code == 201
    assert res2.json()["status"] == "FAILED"
    assert res2.json()["imported_rows"] == 0
    assert test_db_session.scalars(select(Student)).all() == []


def test_valid_xlsx_import_formula_safe_exports_and_audit(
    client: TestClient, test_db_session: Session
) -> None:
    tokens = _setup_import_actors(client)
    admin_hdr = {"Authorization": f"Bearer {tokens['SUPER_ADMIN']}"}
    dept_hdr = {"Authorization": f"Bearer {tokens['DEPT_COORDINATOR']}"}
    student_hdr = {"Authorization": f"Bearer {tokens['STUDENT']}"}

    wb = Workbook()
    ws = wb.active
    ws.append(["roll_number", "full_name", "department_code", "semester_code", "is_pwd"])
    ws.append(["CSE201", "Alice", "CSE", "FALL2026", "true"])
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)

    imp = client.post(
        "/api/v1/imports/students",
        headers=dept_hdr,
        files={
            "file": (
                "students.xlsx",
                xlsx_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert imp.status_code == 201
    assert imp.json()["status"] == "COMPLETED"
    assert imp.json()["imported_rows"] == 1

    # Add a student with a leading '-' in name directly in DB to verify export neutralization
    stu = test_db_session.scalars(select(Student)).first()
    assert stu is not None
    stu.full_name = '=HYPERLINK("http://evil","click")'
    test_db_session.commit()

    # Unauthorized export
    assert client.get("/api/v1/exports/students?format=csv", headers=student_hdr).status_code == 403

    # CSV export neutralizes leading '='
    csv_exp = client.get("/api/v1/exports/students?format=csv", headers=dept_hdr)
    assert csv_exp.status_code == 200
    assert "'=HYPERLINK" in csv_exp.text

    # PDF export produces valid PDF
    pdf_exp = client.get("/api/v1/exports/students?format=pdf", headers=dept_hdr)
    assert pdf_exp.status_code == 200
    assert pdf_exp.content.startswith(b"%PDF")

    # Audit log filterable
    audit = client.get("/api/v1/audit/logs?action=DATA_EXPORTED", headers=admin_hdr)
    assert audit.status_code == 200
    assert audit.json()["total"] >= 2


def test_import_job_is_visible_only_to_uploader_or_global_admin(client: TestClient) -> None:
    tokens = _setup_import_actors(client)
    admin_headers = {"Authorization": "Bearer " + tokens["SUPER_ADMIN"]}
    coordinator_headers = {"Authorization": "Bearer " + tokens["DEPT_COORDINATOR"]}

    upload = client.post(
        "/api/v1/imports/students",
        headers=coordinator_headers,
        files={
            "file": (
                "students.csv",
                b"roll_number,full_name,department_code,semester_code\n"
                b"CSE100,Student,CSE,FALL2026\n",
                "text/csv",
            )
        },
    )
    assert upload.status_code == 201
    job_id = upload.json()["id"]

    assert client.get(f"/api/v1/imports/{job_id}", headers=coordinator_headers).status_code == 200
    other_user = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "other-dept-coordinator@uni.edu",
            "full_name": "Other Department Coordinator",
            "password": "OtherCoordinator!123",
            "role_name": "DEPT_COORDINATOR",
            "department_ids": [],
        },
    )
    assert other_user.status_code == 201
    other_token = client.post(
        "/api/v1/auth/login",
        json={
            "email": "other-dept-coordinator@uni.edu",
            "password": "OtherCoordinator!123",
        },
    ).json()["access_token"]
    other_headers = {"Authorization": "Bearer " + other_token}

    assert client.get(f"/api/v1/imports/{job_id}", headers=other_headers).status_code == 404
    assert client.get(f"/api/v1/imports/{job_id}", headers=admin_headers).status_code == 200
