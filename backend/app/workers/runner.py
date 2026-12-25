"""Background worker. The database is the queue, so jobs survive a restart and need no Redis."""
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import delete, select, update

from ..adapters.maps_discovery import Cancelled, DiscoveryError
from ..config import Settings
from ..db import session_scope
from ..repositories.models import Lead, LeadRequest, UserSession, utcnow
from .pipeline import Pipeline

log = logging.getLogger("leadlens.worker")


class Worker:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.stop_event = threading.Event()
        self.wake = threading.Event()
        self.pipeline = Pipeline(settings)
        self.pool = ThreadPoolExecutor(settings.analysis_workers, thread_name_prefix="analysis")
        self.threads = [threading.Thread(target=self._loop, args=(f,), name=f.__name__, daemon=True)
                        for f in (self._next_request, self._next_reanalysis)]

    def start(self) -> None:
        self._recover()
        for t in self.threads:
            t.start()

    def stop(self) -> None:
        self.stop_event.set()
        for t in self.threads:
            t.join(timeout=15)
        self.pool.shutdown(wait=False, cancel_futures=True)
        self.pipeline.close()

    @property
    def healthy(self) -> bool:
        return all(t.is_alive() for t in self.threads)

    def _recover(self) -> None:
        now = utcnow()
        with session_scope() as db:
            db.execute(update(LeadRequest).where(LeadRequest.status.in_(("Discovering", "Analyzing")))
                       .values(status="Failed", error_code="INTERRUPTED", finished_at=now))
            db.execute(update(Lead).where(Lead.processing_status == "Analyzing").values(processing_status="Pending"))
            cutoff = now - timedelta(days=30.44 * self.settings.retention_months)
            db.execute(delete(LeadRequest).where(LeadRequest.created_at < cutoff))
            db.execute(delete(UserSession).where(
                UserSession.last_seen < now - timedelta(minutes=self.settings.session_idle_minutes)))

    def _loop(self, step) -> None:
        while not self.stop_event.is_set():
            try:
                busy = step()
            except Exception:
                log.exception("worker step failed")
                busy = False
            if not busy:
                self.stop_event.wait(1)

    def _next_request(self) -> bool:
        with session_scope() as db:
            req = db.scalar(select(LeadRequest).where(LeadRequest.status == "Queued")
                            .order_by(LeadRequest.created_at).limit(1))
            if req is None:
                return False
            rid, discovered = req.request_id, req.discovered
            req.status = "Analyzing" if discovered else "Discovering"
            req.stage, req.error_code, req.finished_at = "search", None, None
            req.started_at, req.cancel_requested = utcnow(), False
        try:
            if not discovered:
                self.pipeline.discover(rid, self.stop_event.is_set)
                self._set(rid, status="Analyzing", stage=None)
            self._analyze_all(rid)
            self._set(rid, status="Complete", stage=None, finished_at=utcnow())
        except Cancelled:
            code = "INTERRUPTED" if self.stop_event.is_set() else "CANCELLED"
            self._set(rid, status="Failed", error_code=code, finished_at=utcnow())
        except DiscoveryError as exc:
            log.warning("discovery failed for %s: %s", rid, exc.code)
            self._set(rid, status="Failed", error_code=exc.code, finished_at=utcnow())
        except Exception:
            log.exception("request %s failed", rid)
            self._set(rid, status="Failed", error_code="WORKER_ERROR", finished_at=utcnow())
        return True

    def _analyze_all(self, rid: str) -> None:
        with session_scope() as db:
            ids = list(db.scalars(select(Lead.lead_id).where(
                Lead.request_id == rid, Lead.processing_status.in_(("Pending", "Failed"))).order_by(Lead.position)))
        futures = [self.pool.submit(self.pipeline.analyze, i) for i in ids]
        for f in futures:
            while True:
                try:
                    f.result(timeout=1)
                    break
                except TimeoutError:
                    with session_scope() as db:
                        cancelled = db.scalar(select(LeadRequest.cancel_requested).where(LeadRequest.request_id == rid))
                    if cancelled or self.stop_event.is_set():
                        for other in futures:
                            other.cancel()
                        raise Cancelled from None

    def _next_reanalysis(self) -> bool:
        with session_scope() as db:
            lead_id = db.scalar(select(Lead.lead_id).where(Lead.reanalyze.is_(True)).limit(1))
        if lead_id is None:
            return False
        self.pipeline.analyze(lead_id)
        return True

    @staticmethod
    def _set(rid: str, **values) -> None:
        with session_scope() as db:
            db.execute(update(LeadRequest).where(LeadRequest.request_id == rid).values(**values))
