"""ExportService: CSV and XLSX. Missing values are labelled, never invented."""
import csv
import io
import re

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from ..repositories.models import AuditReport, Lead

MISSING = "Not available"
LABELS = {
    "PENDING": "Pending", "NO_WEBSITE": "No website", "INVALID_URL": "Invalid URL", "UNREACHABLE": "Unreachable",
    "LIMITED_ANALYSIS": "Limited analysis", "ANALYZED": "Analyzed", "WEB_DEVELOPMENT": "Web development",
    "REDESIGN": "Redesign", "SEO": "SEO", "PERFORMANCE_ACCESSIBILITY": "Performance and accessibility",
    "DIGITAL_MARKETING": "Digital marketing", "STRONG": "Strong", "NEEDS_ATTENTION": "Needs attention",
    "WEAK": "Weak", "NOT_MEASURED": "Not measured"}
CATEGORIES = ("Mobile", "SEO", "Performance", "Accessibility", "Content", "Design")
HEADERS = ["Business name", "Address", "Phone", "Website", "Website status", "Status reason", "Opportunities",
           *CATEGORIES, "Audit summary", "Data flags", "Google Maps link", "Analyzed at (UTC)"]


def rows(items: list[tuple[Lead, AuditReport | None]]) -> list[list[str]]:
    out = []
    for lead, report in items:
        ratings = report.ratings if report else {}
        out.append([str(v) if v else MISSING for v in (
            lead.business_name, lead.address, lead.phone, lead.website_url, LABELS[lead.website_status],
            (lead.status_reason or "").replace("_", " ").capitalize(), ", ".join(LABELS[p] for p in lead.profiles),
            *(LABELS[ratings.get(c, "NOT_MEASURED")] for c in CATEGORIES),
            report.summary if report else None, ", ".join(f.replace("_", " ").lower() for f in lead.flags) or "none",
            lead.maps_url, lead.analyzed_at.strftime("%Y-%m-%d %H:%M") if lead.analyzed_at else None)])
    return out


def _safe(value: str) -> str:
    """Stops spreadsheet programs from running text from a listing as a formula."""
    if value[:1] in "=+-@\t\r" and not re.fullmatch(r"\+[\d\s()-]+", value):
        return "'" + value
    return value


def to_csv(data: list[list[str]]) -> bytes:
    buf = io.StringIO(newline="")
    w = csv.writer(buf)
    w.writerow(HEADERS)
    w.writerows([_safe(v) for v in row] for row in data)
    return ("\ufeff" + buf.getvalue()).encode()


def to_xlsx(data: list[list[str]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"
    ws.append(HEADERS)
    for r, row in enumerate(data, 2):
        for c, value in enumerate(row, 1):
            cell = ws.cell(r, c, value)
            cell.data_type = "s"  # always text, never a formula
    for c, header in enumerate(HEADERS, 1):
        ws.cell(1, c).font = Font(bold=True)
        longest = max([len(header), *(len(row[c - 1]) for row in data)])
        ws.column_dimensions[get_column_letter(c)].width = min(longest + 2, 48)
    ws.freeze_panes = "B2"
    ws.auto_filter.ref = ws.dimensions
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
