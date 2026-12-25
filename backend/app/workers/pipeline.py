"""Pipeline stages: discovery for a request, then analysis for each lead."""
import hashlib
import logging
import shutil

from sqlalchemy import delete, func, select, update

from ..adapters import browser_renderer, maps_discovery, pagespeed
from ..adapters.http_fetcher import HttpFetcher
from ..adapters.llm_client import LLMClient
from ..config import Settings
from ..db import session_scope
from ..domain.analysis import ai_analysis_service as ai
from ..domain.classification.opportunity_classifier import classify
from ..domain.detection.website_detector import WebsiteDetector
from ..domain.evaluation.signal_evaluator import RULESET_VERSION, evaluate
from ..domain.extraction.feature_extractor import extract, needs_render
from ..domain.outreach import outreach_generator as outreach
from ..repositories.models import (AuditReport, Lead, LeadRequest, OutreachDraft, Signal,
                                   WebsiteSnapshot, new_id, utcnow)
from ..services import report as reports
from ..services.normalization import normalize_record, region_for

log = logging.getLogger("leadlens.pipeline")


class Pipeline:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.fetcher = HttpFetcher(settings)
        self.detector = WebsiteDetector(self.fetcher, settings)
        self.llm = LLMClient(settings)

    # ---- discovery -------------------------------------------------------
    def discover(self, request_id: str, stopping) -> None:
        with session_scope() as db:
            req = db.get(LeadRequest, request_id)
            criteria = (req.category, req.keywords, req.location, req.lead_count)
            db.execute(delete(Lead).where(Lead.request_id == request_id))
            req.found = req.duplicates = 0
        region = region_for(criteria[2])
        seen: set[str] = set()
        phones: dict[str, str] = {}
        position = 0

        def should_stop() -> bool:
            if stopping():
                return True
            with session_scope() as db:
                return bool(db.scalar(select(LeadRequest.cancel_requested)
                                      .where(LeadRequest.request_id == request_id)))

        workdir = self.settings.data_dir / "runs" / request_id
        try:
            for tag, data in maps_discovery.discover(self.settings, *criteria, workdir, should_stop):
                with session_scope() as db:
                    req = db.get(LeadRequest, request_id)
                    if tag == "PHASE":
                        req.stage = str(data.get("phase", ""))[:20]
                    elif tag in ("BLOCKED", "NO_RESULTS"):
                        req.stage = tag.lower()
                    elif tag == "PROGRESS":
                        req.expected = int(data.get("count") or 0)
                    elif tag == "ROW":
                        req.stage = "details"
                        n = normalize_record(data, region)
                        if n.dedupe_key in seen:
                            req.duplicates += 1
                            continue
                        seen.add(n.dedupe_key)
                        if n.phone and n.phone in phones:
                            n.flags.append("PHONE_REPEATED")
                            first = db.get(Lead, phones[n.phone])
                            if "PHONE_REPEATED" not in first.flags:
                                first.flags = [*first.flags, "PHONE_REPEATED"]
                        position += 1
                        lead = Lead(lead_id=new_id(), request_id=request_id, position=position,
                                    provider=maps_discovery.PROVIDER, **vars(n))
                        if n.phone:
                            phones.setdefault(n.phone, lead.lead_id)
                        db.add(lead)
                        req.found += 1
        finally:
            # Rows are in the database; the scraper's own CSV would be a second copy.
            shutil.rmtree(workdir, ignore_errors=True)
        with session_scope() as db:
            db.get(LeadRequest, request_id).discovered = True

    # ---- analysis --------------------------------------------------------
    def analyze(self, lead_id: str) -> None:
        """Never raises: a problem with one lead must not stop the others."""
        try:
            self._analyze(lead_id)
        except Exception:
            log.exception("analysis failed for lead %s", lead_id)
            with session_scope() as db:
                db.execute(update(Lead).where(Lead.lead_id == lead_id)
                           .values(processing_status="Failed", reanalyze=False))

    def _analyze(self, lead_id: str) -> None:
        with session_scope() as db:
            lead = db.get(Lead, lead_id)
            if lead is None:
                return
            lead.processing_status = "Analyzing"
            name, url, location = lead.business_name, lead.website_url, lead.request.location

        found = self.detector.detect(url)
        status, reason = found.status, found.reason
        signals, render_mode, rendered = [], "static", False
        if status == "ANALYZED":
            try:
                signals = extract(found.html, found.final_url)
                if self.settings.render_enabled and needs_render(signals):
                    html = browser_renderer.render(found.final_url, self.settings)
                    if html:
                        signals, render_mode, rendered = extract(html, found.final_url), "rendered", True
                    else:
                        rendered = None
            except Exception:
                log.exception("parse error for lead %s", lead_id)
                status, reason, signals = "LIMITED_ANALYSIS", "PARSE_ERROR", []
            else:
                signals += pagespeed.measure(found.final_url, self.settings)

        ids = {s.name: new_id() for s in signals}
        checks = evaluate({s.name: s.value for s in signals})
        ratings, profiles = classify(checks, no_website=status == "NO_WEBSITE")
        findings = reports.measured_findings(checks, ids)
        result = {"status": "DETERMINISTIC_ONLY", "summary": None, "findings": [], "rejected": 0}
        if signals:
            result = ai.analyze(self.llm, name, location, [(ids[s.name], s.name, s.value) for s in signals],
                                [c.as_dict() for c in checks])
        ai_findings = [{**f, "source": "ai", "severity": "info"} for f in result["findings"]]

        now = utcnow()
        with session_scope() as db:
            lead = db.get(Lead, lead_id)
            if lead is None:  # deleted while it was being analyzed
                return
            snapshot = WebsiteSnapshot(
                snapshot_id=new_id(), lead_id=lead_id, fetched_at=now, http_status=found.http_status,
                final_url=found.final_url, render_mode=render_mode, blocked_reason=reason,
                content_hash=hashlib.sha256(found.html.encode()).hexdigest() if found.html else None)
            db.add(snapshot)
            db.flush()
            db.add_all(Signal(signal_id=ids[s.name], snapshot_id=snapshot.snapshot_id, category=s.category,
                              name=s.name, value=s.value, evidence_ref=s.evidence_ref) for s in signals)
            if status in ("ANALYZED", "NO_WEBSITE"):
                version = (db.scalar(select(func.max(AuditReport.version))
                                     .where(AuditReport.lead_id == lead_id)) or 0) + 1
                limits = (reports.limitations(checks, result["status"], result["rejected"], rendered)
                          if signals else ["There was no website to check, so no category was rated.",
                                           "The business may have a website that is not on its listing."])
                db.add(AuditReport(
                    lead_id=lead_id, snapshot_id=snapshot.snapshot_id, version=version, status=result["status"],
                    summary=result["summary"] or reports.summarize(status, findings, ratings),
                    ratings=ratings, checks=[c.as_dict() for c in checks] if signals else [],
                    findings=findings + ai_findings, limitations=limits, profiles=profiles,
                    ruleset_version=RULESET_VERSION, prompt_version=ai.PROMPT_VERSION,
                    model_id=self.llm.model_id if result["status"] != "DETERMINISTIC_ONLY" else "none",
                    created_at=now))
                try:
                    body, service = outreach.generate(name, profiles, findings)
                    db.add(OutreachDraft(lead_id=lead_id, body=body, service=service, created_at=now, updated_at=now,
                                         template_version=outreach.TEMPLATE_VERSION))
                except outreach.NoVerifiedFindingError:
                    pass
            lead.website_status, lead.status_reason = status, reason
            lead.profiles = profiles
            lead.processing_status = "Complete" if status in ("ANALYZED", "NO_WEBSITE") else "Limited"
            lead.analyzed_at, lead.reanalyze = now, False

    def close(self) -> None:
        self.fetcher.close()
