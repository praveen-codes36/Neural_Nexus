import csv
import io
from typing import Any

from openpyxl import Workbook

DANGEROUS_CELL_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_spreadsheet_cell(value: Any) -> Any:
    """Neutralize CSV/Excel formula injection by prefixing dangerous leading characters."""
    if value is None:
        return ""
    if isinstance(value, (int, float, bool)):
        return value
    text = str(value)
    if text and text[0] in DANGEROUS_CELL_PREFIXES:
        return f"'{text}"
    return text


def export_to_csv_bytes(headers: list[str], rows: list[list[Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([sanitize_spreadsheet_cell(h) for h in headers])
    for row in rows:
        writer.writerow([sanitize_spreadsheet_cell(cell) for cell in row])
    return buf.getvalue().encode("utf-8")


def export_to_xlsx_bytes(sheet_title: str, headers: list[str], rows: list[list[Any]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_title[:31]
    ws.append([sanitize_spreadsheet_cell(h) for h in headers])
    for row in rows:
        ws.append([sanitize_spreadsheet_cell(cell) for cell in row])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
