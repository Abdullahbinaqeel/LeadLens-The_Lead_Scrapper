"""Data model (SDS 2.4). JSON columns become JSONB on PostgreSQL."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Integer,
                        SmallInteger, String, Text, TypeDecorator, UniqueConstraint)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

Json = JSON().with_variant(JSONB(), "postgresql")

REQUEST_STATUSES = ("Queued", "Discovering", "Analyzing", "Complete", "Failed")
WEBSITE_STATUSES = ("PENDING", "NO_WEBSITE", "INVALID_URL", "UNREACHABLE", "LIMITED_ANALYSIS", "ANALYZED")
PROCESSING_STATUSES = ("Pending", "Analyzing", "Complete", "Limited", "Failed")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


def one_of(column: str, values: tuple[str, ...]) -> CheckConstraint:
    return CheckConstraint(f"{column} IN ({', '.join(repr(v) for v in values)})", name=f"ck_{column}")


class UTC(TypeDecorator):
    """Always stores and returns aware UTC datetimes, including on SQLite."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return value.astimezone(timezone.utc) if value else None

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    __table_args__ = (one_of("role", ("primary", "admin")),)
    user_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(10), default="primary")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UTC)
    created_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)


class UserSession(Base):
    __tablename__ = "user_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    last_seen: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    user: Mapped[User] = relationship()


class LeadRequest(Base):
    __tablename__ = "lead_requests"
    __table_args__ = (CheckConstraint("lead_count BETWEEN 1 AND 50", name="ck_lead_count"),
                      one_of("status", REQUEST_STATUSES))
    request_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id"), index=True)
    category: Mapped[str] = mapped_column(String(120))
    location: Mapped[str] = mapped_column(String(200))
    keywords: Mapped[str | None] = mapped_column(Text)
    lead_count: Mapped[int] = mapped_column(SmallInteger)
    status: Mapped[str] = mapped_column(String(12), default="Queued", index=True)
    stage: Mapped[str | None] = mapped_column(String(20))
    found: Mapped[int] = mapped_column(Integer, default=0)
    expected: Mapped[int | None] = mapped_column(Integer)
    duplicates: Mapped[int] = mapped_column(Integer, default=0)
    discovered: Mapped[bool] = mapped_column(Boolean, default=False)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    error_code: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(UTC, default=utcnow, index=True)
    started_at: Mapped[datetime | None] = mapped_column(UTC)
    finished_at: Mapped[datetime | None] = mapped_column(UTC)


class Lead(Base):
    __tablename__ = "leads"
    __table_args__ = (UniqueConstraint("request_id", "dedupe_key"),
                      one_of("website_status", WEBSITE_STATUSES),
                      one_of("processing_status", PROCESSING_STATUSES))
    lead_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    request_id: Mapped[str] = mapped_column(ForeignKey("lead_requests.request_id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    business_name: Mapped[str] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(String(30))
    website_url: Mapped[str | None] = mapped_column(String(2048))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    dedupe_key: Mapped[str] = mapped_column(String(64))
    website_status: Mapped[str] = mapped_column(String(20), default="PENDING")
    status_reason: Mapped[str | None] = mapped_column(String(60))
    processing_status: Mapped[str] = mapped_column(String(12), default="Pending", index=True)
    reanalyze: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    flags: Mapped[list] = mapped_column(Json, default=list)
    profiles: Mapped[list] = mapped_column(Json, default=list)
    provider: Mapped[str] = mapped_column(String(50))
    provider_ref: Mapped[str] = mapped_column(String(100))
    maps_url: Mapped[str | None] = mapped_column(Text)
    collected_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    analyzed_at: Mapped[datetime | None] = mapped_column(UTC)
    request: Mapped[LeadRequest] = relationship()


class WebsiteSnapshot(Base):
    __tablename__ = "website_snapshots"
    snapshot_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.lead_id", ondelete="CASCADE"), index=True)
    fetched_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    http_status: Mapped[int | None] = mapped_column(SmallInteger)
    final_url: Mapped[str | None] = mapped_column(String(2048))
    render_mode: Mapped[str] = mapped_column(String(10), default="static")
    content_hash: Mapped[str | None] = mapped_column(String(64))
    blocked_reason: Mapped[str | None] = mapped_column(String(60))


class Signal(Base):
    __tablename__ = "signals"
    __table_args__ = (UniqueConstraint("snapshot_id", "name"),)
    signal_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    snapshot_id: Mapped[str] = mapped_column(ForeignKey("website_snapshots.snapshot_id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(80))
    value: Mapped[dict | list | str | int | float | bool | None] = mapped_column(Json)
    evidence_ref: Mapped[str] = mapped_column(String(255))


class AuditReport(Base):
    __tablename__ = "audit_reports"
    __table_args__ = (UniqueConstraint("lead_id", "version"),)
    report_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.lead_id", ondelete="CASCADE"), index=True)
    snapshot_id: Mapped[str | None] = mapped_column(ForeignKey("website_snapshots.snapshot_id", ondelete="SET NULL"))
    version: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20))  # VALIDATED, DETERMINISTIC_ONLY, REVIEW_REQUIRED
    summary: Mapped[str] = mapped_column(Text)
    ratings: Mapped[dict] = mapped_column(Json)
    checks: Mapped[list] = mapped_column(Json)
    findings: Mapped[list] = mapped_column(Json)
    limitations: Mapped[list] = mapped_column(Json)
    profiles: Mapped[list] = mapped_column(Json)
    ruleset_version: Mapped[str] = mapped_column(String(10))
    prompt_version: Mapped[str] = mapped_column(String(10))
    model_id: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)


class OutreachDraft(Base):
    __tablename__ = "outreach_drafts"
    __table_args__ = (one_of("status", ("DRAFT", "READY")),)
    draft_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.lead_id", ondelete="CASCADE"), index=True)
    body: Mapped[str] = mapped_column(Text)
    service: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(8), default="DRAFT")
    template_version: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    edited_at: Mapped[datetime | None] = mapped_column(UTC)
    ready_at: Mapped[datetime | None] = mapped_column(UTC)


class ExportJob(Base):
    """Audit trail of exports. Files are streamed, never kept on disk."""
    __tablename__ = "export_jobs"
    export_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    request_id: Mapped[str] = mapped_column(ForeignKey("lead_requests.request_id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(36))
    format: Mapped[str] = mapped_column(String(4))
    row_count: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(UTC, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(UTC, default=utcnow)
    user_id: Mapped[str | None] = mapped_column(String(36))
    action: Mapped[str] = mapped_column(String(60))
    outcome: Mapped[str] = mapped_column(String(20))
