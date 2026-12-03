from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.schedule import ExamAssignment, ScheduleRun, ScheduleVersion


def _setup_tokens(client: TestClient) -> dict[str, str]:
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

    # Create departments first so we can scope DEPT_COORDINATOR
    cse = client.post(
        "/api/v1/departments", headers=admin_hdr, json={"code": "CSE", "name": "Computer Science"}
    ).json()
    ece = client.post(
        "/api/v1/departments", headers=admin_hdr, json={"code": "ECE", "name": "Electronics"}
    ).json()

    tokens = {"SUPER_ADMIN": admin_tok, "cse_id": str(cse["id"]), "ece_id": str(ece["id"])}
    for role, depts in [
        ("COORDINATOR", []),
        ("DEPT_COORDINATOR", [cse["id"]]),
        ("FACULTY", []),
        ("AUDITOR", []),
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


def test_room_layout_persistence_updates_capacity_and_protects_dimensions(
    client: TestClient,
) -> None:
    tokens = _setup_tokens(client)
    headers = {"Authorization": f"Bearer {tokens['SUPER_ADMIN']}"}
    room_response = client.post(
        "/api/v1/rooms",
        headers=headers,
        json={
            "code": "LAYOUT-101",
            "building": "Main",
            "floor": 1,
            "rows": 2,
            "cols": 2,
            "regular_capacity": 4,
            "is_accessible": True,
            "is_sick_room": False,
        },
    )
    assert room_response.status_code == 201
    room_id = room_response.json()["id"]

    empty_layout = client.get(f"/api/v1/rooms/{room_id}/layout", headers=headers)
    assert empty_layout.status_code == 200
    assert empty_layout.json()["configured"] is False
    assert empty_layout.json()["seats"] == []

    layout = {
        "rows": 2,
        "columns": 2,
        "seats": [
            {
                "id": f"{room_id}-r1c1",
                "roomId": str(room_id),
                "row": 1,
                "column": 1,
                "label": "A1",
                "accessible": True,
                "usable": True,
            },
            {
                "id": f"{room_id}-r1c2",
                "roomId": str(room_id),
                "row": 1,
                "column": 2,
                "label": "A2",
                "accessible": False,
                "usable": True,
            },
            {
                "id": f"{room_id}-r2c1",
                "roomId": str(room_id),
                "row": 2,
                "column": 1,
                "label": "B1",
                "accessible": False,
                "usable": False,
            },
            {
                "id": f"{room_id}-r2c2",
                "roomId": str(room_id),
                "row": 2,
                "column": 2,
                "label": "B2",
                "accessible": False,
                "usable": True,
            },
        ],
    }
    saved_layout = client.put(
        f"/api/v1/rooms/{room_id}/layout",
        headers=headers,
        json=layout,
    )
    assert saved_layout.status_code == 200
    assert saved_layout.json()["configured"] is True
    assert saved_layout.json()["capacity"] == 3
    assert len(saved_layout.json()["seats"]) == 4

    rooms = client.get("/api/v1/rooms", headers=headers)
    saved_room = next(item for item in rooms.json()["items"] if item["id"] == room_id)
    assert saved_room["regular_capacity"] == 3
    assert saved_room["version"] == room_response.json()["version"] + 1

    update_dimensions = client.patch(
        f"/api/v1/rooms/{room_id}",
        headers=headers,
        json={"rows": 3, "version": saved_room["version"]},
    )
    assert update_dimensions.status_code == 409
    assert update_dimensions.json()["error"]["code"] == ("ROOM_LAYOUT_MUST_USE_LAYOUT_ENDPOINT")


def test_full_domain_crud_optimistic_locking_and_scope(
    client: TestClient, test_db_session: Session
) -> None:
    tokens = _setup_tokens(client)
    coord_hdr = {"Authorization": f"Bearer {tokens['COORDINATOR']}"}
    dept_hdr = {"Authorization": f"Bearer {tokens['DEPT_COORDINATOR']}"}
    faculty_hdr = {"Authorization": f"Bearer {tokens['FACULTY']}"}
    auditor_hdr = {"Authorization": f"Bearer {tokens['AUDITOR']}"}
    cse_id = int(tokens["cse_id"])
    ece_id = int(tokens["ece_id"])

    # Semester CRUD + optimistic locking
    sem = client.post(
        "/api/v1/semesters",
        headers=coord_hdr,
        json={
            "code": "FALL2026",
            "name": "Fall 2026",
            "start_date": "2026-12-01",
            "end_date": "2026-12-20",
        },
    )
    assert sem.status_code == 201
    sem_id = sem.json()["id"]

    sem_upd = client.patch(
        f"/api/v1/semesters/{sem_id}",
        headers=coord_hdr,
        json={"name": "Fall 2026 Updated", "version": 1},
    )
    assert sem_upd.status_code == 200
    assert sem_upd.json()["version"] == 2

    stale = client.patch(
        f"/api/v1/semesters/{sem_id}",
        headers=coord_hdr,
        json={"name": "Stale", "version": 1},
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "OPTIMISTIC_LOCK_CONFLICT"

    # Courses + DEPT_COORDINATOR scope enforcement
    cse_course = client.post(
        "/api/v1/courses",
        headers=dept_hdr,
        json={
            "code": "CS101",
            "title": "Algorithms",
            "department_id": cse_id,
            "semester_id": sem_id,
        },
    )
    assert cse_course.status_code == 201
    course_id = cse_course.json()["id"]

    ece_course_denied = client.post(
        "/api/v1/courses",
        headers=dept_hdr,
        json={
            "code": "EC101",
            "title": "Circuits",
            "department_id": ece_id,
            "semester_id": sem_id,
        },
    )
    assert ece_course_denied.status_code == 403

    # Students + privacy masking for AUDITOR vs COORDINATOR
    stu = client.post(
        "/api/v1/students",
        headers=dept_hdr,
        json={
            "roll_number": "CSE001",
            "full_name": "Alice",
            "department_id": cse_id,
            "semester_id": sem_id,
            "is_pwd": True,
            "requires_ground_floor": True,
            "accessibility_notes": "Wheelchair access",
        },
    )
    assert stu.status_code == 201
    student_id = stu.json()["id"]
    assert stu.json()["accessibility_notes"] == "Wheelchair access"

    auditor_students = client.get("/api/v1/students", headers=auditor_hdr)
    assert auditor_students.status_code == 200
    assert auditor_students.json()["items"][0]["accessibility_notes"] is None
    assert auditor_students.json()["items"][0]["is_pwd"] is None

    # Registration
    reg = client.post(
        "/api/v1/registrations",
        headers=dept_hdr,
        json={"student_id": student_id, "course_id": course_id, "semester_id": sem_id},
    )
    assert reg.status_code == 201

    # Rooms + ExamDay + ExamSlot
    room = client.post(
        "/api/v1/rooms",
        headers=coord_hdr,
        json={
            "code": "LH-101",
            "building": "Main",
            "floor": 0,
            "rows": 5,
            "cols": 6,
            "regular_capacity": 30,
            "is_ground_floor": True,
            "is_accessible": True,
        },
    )
    assert room.status_code == 201

    day = client.post(
        "/api/v1/exam-days",
        headers=coord_hdr,
        json={"semester_id": sem_id, "exam_date": "2026-12-05", "day_index": 0},
    )
    assert day.status_code == 201

    slot = client.post(
        "/api/v1/exam-slots",
        headers=coord_hdr,
        json={
            "exam_day_id": day.json()["id"],
            "slot_code": "MORNING",
            "start_time": "09:00:00",
            "end_time": "12:00:00",
            "slot_order": 0,
        },
    )
    assert slot.status_code == 201
    slot_id = slot.json()["id"]

    # Faculty & TA profiles + Availability submit & review
    faculty_me = client.get("/api/v1/auth/me", headers=faculty_hdr).json()
    fac = client.post(
        "/api/v1/faculty",
        headers=coord_hdr,
        json={
            "user_id": faculty_me["id"],
            "employee_code": "FAC001",
            "department_id": cse_id,
        },
    )
    assert fac.status_code == 201

    avail = client.post(
        "/api/v1/availability",
        headers=faculty_hdr,
        json={
            "exam_slot_id": slot_id,
            "department_id": cse_id,
            "is_available": False,
            "reason": "Medical appointment",
        },
    )
    assert avail.status_code == 201
    avail_id = avail.json()["id"]

    review = client.patch(
        f"/api/v1/availability/{avail_id}/review",
        headers=dept_hdr,
        json={"status": "APPROVED", "review_note": "Approved", "version": 1},
    )
    assert review.status_code == 200
    assert review.json()["status"] == "APPROVED"

    # Policies & revisions
    pol = client.put(
        f"/api/v1/policies/{sem_id}",
        headers=coord_hdr,
        json={"faculty_min_duties": 1, "faculty_max_duties": 4, "min_departments_per_room": 2},
    )
    assert pol.status_code == 200
    revs = client.get(f"/api/v1/policies/{sem_id}/revisions", headers=coord_hdr)
    assert revs.status_code == 200
    assert len(revs.json()) == 1

    # Soft deletion when referenced by a historical schedule
    run = ScheduleRun(semester_id=sem_id, random_seed=42, dataset_checksum="abc")
    test_db_session.add(run)
    test_db_session.flush()
    ver = ScheduleVersion(
        semester_id=sem_id,
        run_id=run.id,
        version_number=1,
        dataset_checksum="abc",
    )
    test_db_session.add(ver)
    test_db_session.flush()
    test_db_session.add(
        ExamAssignment(version_id=ver.id, course_id=course_id, exam_slot_id=slot_id)
    )
    test_db_session.commit()

    del_res = client.delete(f"/api/v1/courses/{course_id}", headers=coord_hdr)
    assert del_res.status_code == 204
    listed = client.get("/api/v1/courses", headers=coord_hdr).json()["items"]
    assert len(listed) == 1
    assert listed[0]["is_active"] is False
