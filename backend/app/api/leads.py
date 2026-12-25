import re
from collections import Counter
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, or_, select

from ..domain.outreach import outreach_generator as outreach
from ..repositories.models import (AuditReport, ExportJob, Lead, LeadRequest, OutreachDraft, Signal,
                                   WebsiteSnapshot, utcnow)
from ..services import export as exporter
from ..services.report import reason_text
from .deps import ApiError, CurrentUser, Db, OwnedLead, OwnedRequest, _check_owner
from .schemas import DraftPatch, NewLeadRequest

router = APIRouter()

ERRORS = {
    "SCRAPER_NOT_STARTED": "The lead finder could not start. Check that Node.js is installed.",
    "PLAYWRIGHT_MISSING": "The lead finder is missing a package. Run npm install in the project folder.",
    "SCRAPER_FAILED": "The lead finder stopped before it finished. Chrome may have been closed.",
    "DISCOVERY_TIMEOUT": "Google Maps did not respond in time. Wait a while before trying again.",
    "INTERRUPTED": "LeadLens was closed while this search was running.",
    "CANCELLED": "You stopped this search.",
    "WORKER_ERROR": "Something went wrong while processing this search.",
}
TERMINAL = ("Complete", "Limited", "Failed")


def request_out(r: LeadRequest, leads: list[Lead]) -> dict:
    return {
        "request_id": r.request_id, "category": r.category, "location": r.location, "keywords": r.keywords,
        "lead_count": r.lead_count, "status": r.status, "stage": r.stage, "found": r.found, "expected": r.expected,
        "duplicates": r.duplicates, "error_code": r.error_code,
        "error": ERRORS.get(r.error_code, ERRORS["WORKER_ERROR"]) if r.error_code else None,
        "created_at": r.created_at, "started_at": r.started_at, "finished_at": r.finished_at,
        "counts": {
            "total": len(leads), "processed": sum(x.processing_status in TERMINAL for x in leads),
            "with_phone": sum(bool(x.phone) for x in leads), "flagged": sum(bool(x.flags) for x in leads),
            "website_status": Counter(x.website_status for x in leads),
            "profiles": Counter(p for x in leads for p in x.profiles)}}


def lead_out(x: Lead) -> dict:
    return {k: getattr(x, k) for k in (
        "lead_id", "request_id", "position", "business_name", "address", "phone", "website_url", "latitude",
        "longitude", "website_status", "status_reason", "processing_status", "reanalyze", "flags", "profiles",
        "maps_url", "collected_at", "analyzed_at")} | {"reason_text": reason_text(x.status_reason)}


def _visible(user):
    return LeadRequest.user_id == user.user_id


@router.post("/lead-requests", status_code=202)
def create_request(body: NewLeadRequest, db: Db, user: CurrentUser) -> dict:
    waiting = db.scalar(select(func.count()).select_from(LeadRequest).where(
        _visible(user), LeadRequest.status.in_(("Queued", "Discovering", "Analyzing"))))
    if waiting >= 10:
        raise ApiError(409, "QUEUE_FULL", "Ten searches are already waiting. Let some finish first.")
    req = LeadRequest(user_id=user.user_id, category=body.category, location=body.location,
                      keywords=body.keywords or None, lead_count=body.lead_count)
    db.add(req)
    db.commit()
    return {"request_id": req.request_id, "status": req.status}


@router.get("/lead-requests")
def list_requests(db: Db, user: CurrentUser, page: int = Query(1, ge=1), size: int = Query(25, ge=1, le=100)) -> dict:
    total = db.scalar(select(func.count()).select_from(LeadRequest).where(_visible(user)))
    reqs = db.scalars(select(LeadRequest).where(_visible(user)).order_by(LeadRequest.created_at.desc())
                      .offset((page - 1) * size).limit(size)).all()
    by_request: dict[str, list[Lead]] = {r.request_id: [] for r in reqs}
    for lead in db.scalars(select(Lead).where(Lead.request_id.in_(by_request))):
        by_request[lead.request_id].append(lead)
    return {"items": [request_out(r, by_request[r.request_id]) for r in reqs], "total": total, "page": page, "size": size}


@router.get("/overview")
def overview(db: Db, user: CurrentUser) -> dict:
    leads = db.scalars(select(Lead).join(LeadRequest).where(_visible(user))).all()
    ready = db.scalar(select(func.count(func.distinct(OutreachDraft.lead_id))).join(Lead).join(LeadRequest)
                      .where(_visible(user), OutreachDraft.status == "READY"))
    return {"leads": len(leads), "opportunities": sum(bool(x.profiles) for x in leads),
            "with_phone": sum(bool(x.phone) for x in leads), "drafts_ready": ready,
            "searches": db.scalar(select(func.count()).select_from(LeadRequest).where(_visible(user))),
            "website_status": Counter(x.website_status for x in leads),
            "profiles": Counter(p for x in leads for p in x.profiles)}


@router.get("/lead-requests/{request_id}")
def get_request(req: OwnedRequest, db: Db) -> dict:
    return request_out(req, list(db.scalars(select(Lead).where(Lead.request_id == req.request_id))))


def _filtered(req: LeadRequest, status: str | None, profile: str | None, q: str | None):
    stmt = select(Lead).where(Lead.request_id == req.request_id)
    if status:
        stmt = stmt.where(Lead.website_status.in_(status.split(",")))
    if q and q.strip():
        term = "%" + re.sub(r"([\\%_])", r"\\\1", q.strip().lower()) + "%"
        stmt = stmt.where(or_(*(func.lower(c).like(term, escape="\\") for c in
                                (Lead.business_name, Lead.address, Lead.phone, Lead.website_url))))
    return stmt, (lambda x: not profile or profile in x.profiles)


SORTS = {"position": Lead.position, "name": func.lower(Lead.business_name), "status": Lead.website_status}


@router.get("/lead-requests/{request_id}/leads")
def list_leads(req: OwnedRequest, db: Db, status: str | None = Query(None, max_length=120),
               profile: str | None = Query(None, max_length=40), q: str | None = Query(None, max_length=100),
               sort: Literal["position", "name", "status"] = "position", order: Literal["asc", "desc"] = "asc",
               page: int = Query(1, ge=1), size: int = Query(25, ge=1, le=50)) -> dict:
    stmt, keep = _filtered(req, status, profile, q)
    col = SORTS[sort]
    items = [x for x in db.scalars(stmt.order_by(col.desc() if order == "desc" else col, Lead.position)) if keep(x)]
    return {"items": [lead_out(x) for x in items[(page - 1) * size: page * size]],
            "total": len(items), "page": page, "size": size}


@router.post("/lead-requests/{request_id}/cancel", status_code=202)
def cancel_request(req: OwnedRequest, db: Db) -> dict:
    if req.status == "Queued":
        req.status, req.error_code, req.finished_at = "Failed", "CANCELLED", utcnow()
    elif req.status in ("Discovering", "Analyzing"):
        req.cancel_requested = True
    else:
        raise ApiError(409, "NOT_RUNNING", "This search has already finished.")
    db.commit()
    return {"status": req.status}


@router.post("/lead-requests/{request_id}/retry", status_code=202)
def retry_request(req: OwnedRequest, db: Db) -> dict:
    if req.status != "Failed":
        raise ApiError(409, "NOT_FAILED", "Only a stopped or failed search can be started again.")
    req.status, req.error_code, req.finished_at, req.cancel_requested = "Queued", None, None, False
    db.commit()
    return {"status": req.status}


@router.delete("/lead-requests/{request_id}", status_code=204)
def delete_request(req: OwnedRequest, db: Db) -> None:
    if req.status in ("Discovering", "Analyzing"):
        raise ApiError(409, "RUNNING", "Stop this search before deleting it.")
    db.delete(req)
    db.commit()


@router.get("/lead-requests/{request_id}/export")
def export(req: OwnedRequest, db: Db, user: CurrentUser, format: Literal["csv", "xlsx"] = "csv",
           status: str | None = Query(None, max_length=120), profile: str | None = Query(None, max_length=40),
           q: str | None = Query(None, max_length=100)) -> Response:
    stmt, keep = _filtered(req, status, profile, q)
    leads = [x for x in db.scalars(stmt.order_by(Lead.position)) if keep(x)]
    if not leads:
        raise ApiError(400, "NOTHING_TO_EXPORT", "There are no leads to export with these filters.")
    latest: dict[str, AuditReport] = {}
    for r in db.scalars(select(AuditReport).where(AuditReport.lead_id.in_([x.lead_id for x in leads]))
                        .order_by(AuditReport.version)):
        latest[r.lead_id] = r
    data = exporter.rows([(x, latest.get(x.lead_id)) for x in leads])
    content = exporter.to_csv(data) if format == "csv" else exporter.to_xlsx(data)
    db.add(ExportJob(request_id=req.request_id, user_id=user.user_id, format=format, row_count=len(leads)))
    db.commit()
    name = re.sub(r"[^a-z0-9]+", "-", f"{req.category} {req.location}".lower()).strip("-") or "leads"
    media = "text/csv; charset=utf-8" if format == "csv" else \
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return Response(content, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="{name}.{format}"'})


# ---- single lead -----------------------------------------------------------
def _draft(db, lead_id: str) -> OutreachDraft | None:
    return db.scalar(select(OutreachDraft).where(OutreachDraft.lead_id == lead_id)
                     .order_by(OutreachDraft.created_at.desc()).limit(1))


def draft_out(d: OutreachDraft) -> dict:
    return {k: getattr(d, k) for k in ("draft_id", "lead_id", "body", "service", "status", "updated_at",
                                       "edited_at", "ready_at")}


@router.get("/leads/{lead_id}")
def get_lead(lead: OwnedLead, db: Db) -> dict:
    snap = db.scalar(select(WebsiteSnapshot).where(WebsiteSnapshot.lead_id == lead.lead_id)
                     .order_by(WebsiteSnapshot.fetched_at.desc()).limit(1))
    versions = db.scalars(select(AuditReport.version).where(AuditReport.lead_id == lead.lead_id)
                          .order_by(AuditReport.version.desc())).all()
    draft = _draft(db, lead.lead_id)
    return lead_out(lead) | {
        "provider": lead.provider, "category": lead.request.category, "location": lead.request.location,
        "report_versions": versions, "draft_status": draft.status if draft else None,
        "snapshot": {k: getattr(snap, k) for k in ("fetched_at", "http_status", "final_url", "render_mode")}
        if snap else None}


@router.get("/leads/{lead_id}/report")
def get_report(lead: OwnedLead, db: Db, version: int | None = Query(None, ge=1)) -> dict:
    stmt = select(AuditReport).where(AuditReport.lead_id == lead.lead_id).order_by(AuditReport.version.desc())
    r = db.scalar((stmt.where(AuditReport.version == version) if version else stmt).limit(1))
    if r is None:
        raise ApiError(404, "NO_REPORT", "There is no audit report for this lead.")
    signals = db.scalars(select(Signal).where(Signal.snapshot_id == r.snapshot_id)).all() if r.snapshot_id else []
    return {k: getattr(r, k) for k in ("report_id", "version", "status", "summary", "ratings", "checks", "findings",
                                       "limitations", "profiles", "ruleset_version", "prompt_version", "model_id",
                                       "created_at")} | {
        "signals": {s.signal_id: {"name": s.name, "category": s.category, "value": s.value, "ref": s.evidence_ref}
                    for s in signals}}


@router.post("/leads/{lead_id}/reanalyze", status_code=202)
def reanalyze(lead: OwnedLead, db: Db) -> dict:
    if lead.reanalyze or lead.processing_status in ("Pending", "Analyzing"):
        raise ApiError(409, "ALREADY_RUNNING", "This lead is already being analyzed.")
    lead.reanalyze = True
    db.commit()
    return {"job_id": lead.lead_id}


@router.get("/leads/{lead_id}/outreach")
def get_outreach(lead: OwnedLead, db: Db) -> dict:
    d = _draft(db, lead.lead_id)
    if d is None:
        raise ApiError(404, "NO_DRAFT", "No draft was written, because there is no measured finding to base it on.")
    return draft_out(d)


def _owned_draft(draft_id: str, db, user) -> OutreachDraft:
    d = db.get(OutreachDraft, draft_id)
    if d is None:
        raise ApiError(404, "NOT_FOUND", "This draft does not exist or was deleted.")
    _check_owner(db.get(Lead, d.lead_id).request, user)
    return d


@router.patch("/outreach-drafts/{draft_id}")
def edit_draft(draft_id: str, body: DraftPatch, db: Db, user: CurrentUser) -> dict:
    d = _owned_draft(draft_id, db, user)
    if body.updated_at.replace("Z", "+00:00") != d.updated_at.isoformat():
        raise ApiError(409, "CONFLICT", "This draft was changed in another window. Reload to see the latest text.")
    d.body, d.status, d.ready_at = body.text, "DRAFT", None
    d.updated_at = d.edited_at = utcnow()
    db.commit()
    return draft_out(d)


@router.post("/outreach-drafts/{draft_id}/ready")
def mark_ready(draft_id: str, db: Db, user: CurrentUser) -> dict:
    d = _owned_draft(draft_id, db, user)
    d.status = "READY"
    d.ready_at = d.updated_at = utcnow()
    db.commit()
    return draft_out(d)


assert outreach.MAX_BODY_CHARS == 1200  # keep DraftPatch.text in step with the generator
