import io
import zipfile
from pathlib import Path

from defusedxml import ElementTree as DefusedET
from fastapi import UploadFile, status

from app.core.config import Settings
from app.core.exceptions import AppError

ALLOWED_EXTENSIONS = {".csv", ".xlsx"}
ALLOWED_MIME_TYPES = {
    "text/csv",
    "application/csv",
    "text/plain",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
}
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def is_formula_injection(value: object) -> bool:
    if not isinstance(value, str):
        return False
    stripped = value.lstrip()
    return bool(stripped) and value[0] in FORMULA_PREFIXES


async def read_and_validate_upload(file: UploadFile, settings: Settings) -> tuple[str, bytes]:
    """Validate extension, MIME, byte size, encoding, and zip/XML safety."""
    filename = file.filename or ""
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise AppError(
            code="UNSUPPORTED_FILE_TYPE",
            message="Only .csv and .xlsx files are supported.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if file.content_type and file.content_type.lower() not in ALLOWED_MIME_TYPES:
        raise AppError(
            code="UNSUPPORTED_MIME_TYPE",
            message=f"Unsupported content type: {file.content_type}",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    raw = await file.read(settings.MAX_UPLOAD_SIZE_BYTES + 1)
    if len(raw) == 0:
        raise AppError(
            code="EMPTY_UPLOAD",
            message="Uploaded file is empty.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(raw) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise AppError(
            code="FILE_TOO_LARGE",
            message=f"File exceeds maximum size of {settings.MAX_UPLOAD_SIZE_BYTES} bytes.",
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
        )

    if ext == ".csv":
        try:
            raw.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise AppError(
                code="INVALID_ENCODING",
                message="CSV files must be valid UTF-8.",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc
    elif ext == ".xlsx":
        validate_xlsx_archive_safety(raw, max_uncompressed=settings.MAX_XLSX_UNCOMPRESSED_BYTES)

    return ext, raw


def validate_xlsx_archive_safety(raw: bytes, *, max_uncompressed: int) -> None:
    """Reject corrupted archives, zip bombs, and unsafe XML payloads in .xlsx files."""
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            total_uncompressed = 0
            for info in zf.infolist():
                if info.file_size < 0:
                    raise AppError(
                        code="INVALID_ARCHIVE",
                        message="Invalid archive entry.",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                total_uncompressed += info.file_size
                if total_uncompressed > max_uncompressed:
                    raise AppError(
                        code="ARCHIVE_TOO_LARGE",
                        message="XLSX uncompressed content exceeds safety limit.",
                        status_code=status.HTTP_400_BAD_REQUEST,
                    )
                if info.filename.lower().endswith(".xml"):
                    with zf.open(info) as xml_file:
                        DefusedET.fromstring(xml_file.read())
    except AppError:
        raise
    except Exception as exc:
        raise AppError(
            code="MALICIOUS_OR_CORRUPT_XLSX",
            message="Invalid or unsafe XLSX archive.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc
