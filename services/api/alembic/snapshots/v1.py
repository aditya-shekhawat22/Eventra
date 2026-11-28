"""Eventra data model. Every tenant-owned table carries workspace_id, a UUID PK and timestamps.

Tenant consistency of cross-table references is enforced transactionally in the service layer
(``app.deps.get_scoped``) and by the scoped query helpers; every FK is a real foreign key.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from geoalchemy2 import Geometry
from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, declared_attr, mapped_column

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass

EMBED_DIM = 384


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Timestamped:
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Tenant(Timestamped):
    @declared_attr
    def workspace_id(cls) -> Mapped[uuid.UUID]:  # noqa: N805
        return mapped_column(UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)


def fk(table: str, nullable: bool = True, ondelete: str = "CASCADE"):
    return mapped_column(UUID(as_uuid=True), ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, index=True)


# ---------------------------------------------------------------- identity
class Workspace(Timestamped, Base):
    __tablename__ = "workspaces"
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    mode: Mapped[str] = mapped_column(String(16), default="demo", nullable=False)  # demo | live
    settings: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class User(Timestamped, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Membership(Tenant, Base):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("workspace_id", "user_id"),)
    user_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # admin analyst manager viewer


class SessionToken(Timestamped, Base):
    __tablename__ = "sessions"
    user_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    csrf_token: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ---------------------------------------------------------------- market entities
class Organiser(Tenant, Base):
    __tablename__ = "organisers"
    __table_args__ = (UniqueConstraint("workspace_id", "canonical_name"), Index("ix_org_ws_status", "workspace_id", "status"))
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    canonical_name: Mapped[str] = mapped_column(String(300), nullable=False)
    aliases: Mapped[list[str]] = mapped_column(ARRAY(String), default=list, nullable=False)
    website: Mapped[str | None] = mapped_column(String(500))
    type: Mapped[str] = mapped_column(String(40), default="organiser", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)  # active | archived
    is_competitor: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    hq_country: Mapped[str | None] = mapped_column(String(2))
    description: Mapped[str | None] = mapped_column(Text)
    swot_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Sector(Tenant, Base):
    __tablename__ = "sectors"
    __table_args__ = (UniqueConstraint("workspace_id", "name"),)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = fk("sectors", ondelete="SET NULL")


class Venue(Tenant, Base):
    __tablename__ = "venues"
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    city: Mapped[str | None] = mapped_column(String(120))
    country: Mapped[str | None] = mapped_column(String(2), index=True)
    geometry = mapped_column(Geometry("POINT", srid=4326, spatial_index=True), nullable=True)
    geocode_provenance: Mapped[str | None] = mapped_column(String(300))
    source_id: Mapped[uuid.UUID | None] = fk("sources", ondelete="SET NULL")


class Event(Tenant, Base):
    __tablename__ = "events"
    __table_args__ = (UniqueConstraint("workspace_id", "canonical_name", "organiser_id"),)
    organiser_id: Mapped[uuid.UUID | None] = fk("organisers", ondelete="SET NULL")
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    canonical_name: Mapped[str] = mapped_column(String(300), nullable=False)
    sector_id: Mapped[uuid.UUID | None] = fk("sectors", ondelete="SET NULL")
    canonical_url: Mapped[str | None] = mapped_column(String(800))
    external_id: Mapped[str | None] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Edition(Tenant, Base):
    __tablename__ = "editions"
    __table_args__ = (
        UniqueConstraint("event_id", "edition_label"),
        CheckConstraint("end_date IS NULL OR start_date IS NULL OR end_date >= start_date", name="ck_edition_dates"),
        Index("ix_ed_ws_status", "workspace_id", "status"),
        Index("ix_ed_ws_dates", "workspace_id", "start_date", "end_date"),
        Index("ix_ed_ws_country", "workspace_id", "country"),
    )
    event_id: Mapped[uuid.UUID] = fk("events", nullable=False)
    edition_label: Mapped[str] = mapped_column(String(60), nullable=False)
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    venue_id: Mapped[uuid.UUID | None] = fk("venues", ondelete="SET NULL")
    country: Mapped[str | None] = mapped_column(String(2))
    city: Mapped[str | None] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(16), default="SCHEDULED", nullable=False)
    verification_status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False)
    published: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_url: Mapped[str | None] = mapped_column(String(800))
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class Metric(Tenant, Base):
    __tablename__ = "metrics"
    __table_args__ = (UniqueConstraint("edition_id", "metric_key", "period"),)
    edition_id: Mapped[uuid.UUID] = fk("editions", nullable=False)
    metric_key: Mapped[str] = mapped_column(String(60), nullable=False)  # exhibitors attendees net_sqm revenue sponsors
    value: Mapped[float | None] = mapped_column(Numeric(18, 2))  # NULL = unknown, never zero
    unit: Mapped[str] = mapped_column(String(30), nullable=False)
    definition: Mapped[str | None] = mapped_column(String(300))
    period: Mapped[str] = mapped_column(String(30), default="edition", nullable=False)
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")


class EditionParticipant(Tenant, Base):
    """Public exhibitor / sponsor records for an edition."""
    __tablename__ = "edition_participants"
    edition_id: Mapped[uuid.UUID] = fk("editions", nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="exhibitor", nullable=False)  # exhibitor | sponsor
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")


# ---------------------------------------------------------------- sources & evidence
class Source(Tenant, Base):
    __tablename__ = "sources"
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    url: Mapped[str] = mapped_column(String(800), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)  # csv rss json fixture website
    permission_basis: Mapped[str] = mapped_column(String(40), nullable=False)
    allowed_host: Mapped[str | None] = mapped_column(String(255))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    schedule: Mapped[int | None] = mapped_column(Integer)  # interval minutes, NULL = manual only
    rate_limit_seconds: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    owner_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    etag: Mapped[str | None] = mapped_column(String(200))
    config: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class SourceRun(Tenant, Base):
    __tablename__ = "source_runs"
    source_id: Mapped[uuid.UUID] = fk("sources", nullable=False)
    job_id: Mapped[uuid.UUID | None] = fk("jobs", ondelete="SET NULL")
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class Evidence(Tenant, Base):
    __tablename__ = "evidence"
    __table_args__ = (UniqueConstraint("workspace_id", "content_hash"),)
    source_id: Mapped[uuid.UUID | None] = fk("sources", ondelete="SET NULL")
    url: Mapped[str | None] = mapped_column(String(800))
    title: Mapped[str | None] = mapped_column(String(400))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    object_key: Mapped[str | None] = mapped_column(String(500))
    excerpt: Mapped[str | None] = mapped_column(Text)
    extracted_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    verification_status: Mapped[str] = mapped_column(String(16), default="unverified", nullable=False)
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Claim(Tenant, Base):
    __tablename__ = "claims"
    organiser_id: Mapped[uuid.UUID | None] = fk("organisers")
    edition_id: Mapped[uuid.UUID | None] = fk("editions")
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")
    claim_type: Mapped[str] = mapped_column(String(40), nullable=False)  # financial partnership acquisition leadership pricing portfolio
    title: Mapped[str] = mapped_column(String(400), nullable=False)
    value_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    observed_at: Mapped[date | None] = mapped_column(Date)
    review_status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending approved rejected


class Change(Tenant, Base):
    __tablename__ = "changes"
    __table_args__ = (UniqueConstraint("workspace_id", "fingerprint"),)
    entity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    field_name: Mapped[str] = mapped_column(String(60), nullable=False)
    before_json: Mapped[dict | None] = mapped_column(JSONB)
    after_json: Mapped[dict | None] = mapped_column(JSONB)
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")
    material: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)


class Import(Tenant, Base):
    __tablename__ = "imports"
    __table_args__ = (UniqueConstraint("workspace_id", "checksum"),)
    user_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    filename: Mapped[str] = mapped_column(String(300), nullable=False)
    object_key: Mapped[str] = mapped_column(String(500), nullable=False)
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="previewed", nullable=False)  # previewed committed
    errors_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    counts_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    rows_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class ReviewItem(Tenant, Base):
    __tablename__ = "review_items"
    __table_args__ = (UniqueConstraint("workspace_id", "fingerprint"), Index("ix_review_ws_status", "workspace_id", "status"))
    kind: Mapped[str] = mapped_column(String(30), nullable=False)  # new_edition edition_change claim
    entity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending approved rejected merged
    reviewer_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    reason: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_id: Mapped[uuid.UUID | None] = fk("sources", ondelete="SET NULL")
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")
    import_id: Mapped[uuid.UUID | None] = fk("imports", ondelete="SET NULL")
    duplicate_of: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)


# ---------------------------------------------------------------- documents
class Folder(Tenant, Base):
    __tablename__ = "folders"
    parent_id: Mapped[uuid.UUID | None] = fk("folders")
    name: Mapped[str] = mapped_column(String(200), nullable=False)


class Document(Tenant, Base):
    __tablename__ = "documents"
    __table_args__ = (Index("ix_doc_ws_status", "workspace_id", "status"),)
    title: Mapped[str] = mapped_column(String(400), nullable=False)
    folder_id: Mapped[uuid.UUID | None] = fk("folders", ondelete="SET NULL")
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)  # queued processing ready failed
    visibility: Mapped[str] = mapped_column(String(16), default="private", nullable=False)  # private | workspace
    tags: Mapped[list[str]] = mapped_column(ARRAY(String), default=list, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text)
    current_version_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    error: Mapped[str | None] = mapped_column(Text)
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class DocumentVersion(Tenant, Base):
    __tablename__ = "document_versions"
    __table_args__ = (UniqueConstraint("workspace_id", "sha256"),)
    document_id: Mapped[uuid.UUID] = fk("documents", nullable=False)
    version_no: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    filename: Mapped[str] = mapped_column(String(400), nullable=False)
    object_key: Mapped[str] = mapped_column(String(500), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    mime: Mapped[str] = mapped_column(String(120), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    page_count: Mapped[int | None] = mapped_column(Integer)
    is_scanned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class DocumentAcl(Tenant, Base):
    __tablename__ = "document_acl"
    __table_args__ = (UniqueConstraint("document_id", "user_id"),)
    document_id: Mapped[uuid.UUID] = fk("documents", nullable=False)
    user_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    role: Mapped[str] = mapped_column(String(16), default="reader", nullable=False)
    permission: Mapped[str] = mapped_column(String(16), default="read", nullable=False)  # read | write


class DocumentPage(Tenant, Base):
    __tablename__ = "document_pages"
    __table_args__ = (UniqueConstraint("version_id", "page_number"),)
    version_id: Mapped[uuid.UUID] = fk("document_versions", nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str | None] = mapped_column(String(120))  # sheet / slide name
    text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    layout_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    confidence: Mapped[float | None] = mapped_column(Float)
    ocr: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    needs_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Chunk(Tenant, Base):
    __tablename__ = "chunks"
    __table_args__ = (
        Index("ix_chunks_tsv", "tsv", postgresql_using="gin"),
        Index("ix_chunks_embedding", "embedding", postgresql_using="hnsw", postgresql_ops={"embedding": "vector_cosine_ops"}),
    )
    version_id: Mapped[uuid.UUID] = fk("document_versions", nullable=False)
    document_id: Mapped[uuid.UUID] = fk("documents", nullable=False)
    page_id: Mapped[uuid.UUID | None] = fk("document_pages")
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding = mapped_column(Vector(EMBED_DIM), nullable=True)
    locator_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    tsv = mapped_column(TSVECTOR, Computed("to_tsvector('simple', text)", persisted=True))


class OcrCorrection(Tenant, Base):
    __tablename__ = "ocr_corrections"
    page_id: Mapped[uuid.UUID] = fk("document_pages", nullable=False)
    before_text: Mapped[str] = mapped_column(Text, nullable=False)
    after_text: Mapped[str] = mapped_column(Text, nullable=False)
    reviewer_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")


# ---------------------------------------------------------------- copilot
class Conversation(Tenant, Base):
    __tablename__ = "conversations"
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    title: Mapped[str] = mapped_column(String(300), default="New conversation", nullable=False)
    mode: Mapped[str] = mapped_column(String(16), default="general", nullable=False)  # general documents data
    document_ids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class Message(Tenant, Base):
    __tablename__ = "messages"
    conversation_id: Mapped[uuid.UUID] = fk("conversations", nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="complete", nullable=False)  # streaming complete cancelled error unavailable
    meta: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class Citation(Tenant, Base):
    __tablename__ = "citations"
    message_id: Mapped[uuid.UUID] = fk("messages", nullable=False)
    chunk_id: Mapped[uuid.UUID | None] = fk("chunks", ondelete="SET NULL")
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")
    label: Mapped[str] = mapped_column(String(20), nullable=False)
    locator_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


# ---------------------------------------------------------------- research
class ResearchRun(Tenant, Base):
    __tablename__ = "research_runs"
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    scope: Mapped[str | None] = mapped_column(Text)
    plan_json: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)  # draft queued running succeeded failed cancelled
    budget_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    document_ids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    source_ids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    synthesis_mode: Mapped[str | None] = mapped_column(String(20))
    report_md: Mapped[str | None] = mapped_column(Text)
    job_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    error: Mapped[str | None] = mapped_column(Text)
    progress: Mapped[float] = mapped_column(Float, default=0, nullable=False)


class ResearchStep(Tenant, Base):
    __tablename__ = "research_steps"
    run_id: Mapped[uuid.UUID] = fk("research_runs", nullable=False)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(400), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    result_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class ResearchClaim(Tenant, Base):
    __tablename__ = "research_claims"
    run_id: Mapped[uuid.UUID] = fk("research_runs", nullable=False)
    claim: Mapped[str] = mapped_column(Text, nullable=False)
    subject: Mapped[str | None] = mapped_column(String(300))
    attribute: Mapped[str | None] = mapped_column(String(100))
    value: Mapped[str | None] = mapped_column(String(100))
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")
    chunk_id: Mapped[uuid.UUID | None] = fk("chunks", ondelete="SET NULL")
    locator_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.5, nullable=False)
    contradiction_group: Mapped[str | None] = mapped_column(String(64))


# ---------------------------------------------------------------- monitoring
class Watchlist(Tenant, Base):
    __tablename__ = "watchlists"
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    filters_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    shared: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Alert(Tenant, Base):
    __tablename__ = "alerts"
    __table_args__ = (UniqueConstraint("workspace_id", "user_id", "dedup_key"), Index("ix_alert_user", "workspace_id", "user_id", "read_at"))
    user_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    watchlist_id: Mapped[uuid.UUID | None] = fk("watchlists", ondelete="SET NULL")
    change_id: Mapped[uuid.UUID | None] = fk("changes", ondelete="SET NULL")
    conflict_id: Mapped[uuid.UUID | None] = fk("conflicts", ondelete="SET NULL")
    type: Mapped[str] = mapped_column(String(20), nullable=False)  # change conflict
    severity: Mapped[str] = mapped_column(String(10), nullable=False)  # high medium low
    title: Mapped[str] = mapped_column(String(400), nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    dedup_key: Mapped[str] = mapped_column(String(128), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Conflict(Tenant, Base):
    __tablename__ = "conflicts"
    __table_args__ = (UniqueConstraint("workspace_id", "edition_a", "edition_b"),)
    edition_a: Mapped[uuid.UUID] = fk("editions", nullable=False)
    edition_b: Mapped[uuid.UUID] = fk("editions", nullable=False)
    overlap_days: Mapped[int] = mapped_column(Integer, nullable=False)
    severity: Mapped[str] = mapped_column(String(10), nullable=False)
    rationale: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    audience_overlap: Mapped[str] = mapped_column(String(16), default="possible", nullable=False)  # possible confirmed
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False)  # open dismissed resolved
    note: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


# ---------------------------------------------------------------- opportunities & forecasts
class Opportunity(Tenant, Base):
    __tablename__ = "opportunities"
    country: Mapped[str] = mapped_column(String(2), nullable=False)
    sector_id: Mapped[uuid.UUID | None] = fk("sectors", ondelete="SET NULL")
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    inputs_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    weights_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    score: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)  # draft submitted approved rejected
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class ForecastSeries(Tenant, Base):
    __tablename__ = "forecast_series"
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    metric_key: Mapped[str] = mapped_column(String(60), nullable=False)
    scope_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    frequency: Mapped[str] = mapped_column(String(10), default="M", nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False)
    synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class ForecastObservation(Tenant, Base):
    __tablename__ = "forecast_observations"
    __table_args__ = (UniqueConstraint("series_id", "period"),)
    series_id: Mapped[uuid.UUID] = fk("forecast_series", nullable=False)
    period: Mapped[date] = mapped_column(Date, nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    evidence_id: Mapped[uuid.UUID | None] = fk("evidence", ondelete="SET NULL")


class ForecastRun(Tenant, Base):
    __tablename__ = "forecast_runs"
    series_id: Mapped[uuid.UUID] = fk("forecast_series", nullable=False)
    owner_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    model: Mapped[str] = mapped_column(String(60), nullable=False)  # comma list requested
    parameters_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    metrics_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)
    model_version: Mapped[str | None] = mapped_column(String(60))
    job_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    error: Mapped[str | None] = mapped_column(Text)


class ForecastPoint(Tenant, Base):
    __tablename__ = "forecast_points"
    run_id: Mapped[uuid.UUID] = fk("forecast_runs", nullable=False)
    model: Mapped[str] = mapped_column(String(40), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), default="forecast", nullable=False)  # forecast | backtest
    period: Mapped[date] = mapped_column(Date, nullable=False)
    prediction: Mapped[float] = mapped_column(Float, nullable=False)
    lower: Mapped[float | None] = mapped_column(Float)
    upper: Mapped[float | None] = mapped_column(Float)


# ---------------------------------------------------------------- reports & collaboration
class Report(Tenant, Base):
    __tablename__ = "reports"
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    filters_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    snapshot_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)  # draft published
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ReportExport(Tenant, Base):
    __tablename__ = "report_exports"
    report_id: Mapped[uuid.UUID] = fk("reports", nullable=False)
    report_version: Mapped[int] = mapped_column(Integer, nullable=False)
    format: Mapped[str] = mapped_column(String(10), nullable=False)
    object_key: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    job_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class SavedView(Tenant, Base):
    __tablename__ = "saved_views"
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    page: Mapped[str] = mapped_column(String(40), nullable=False)
    filters_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class Comment(Tenant, Base):
    __tablename__ = "comments"
    resource_type: Mapped[str] = mapped_column(String(30), nullable=False)
    resource_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    author_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)


class Task(Tenant, Base):
    __tablename__ = "tasks"
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    assignee_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    created_by: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    resource_type: Mapped[str | None] = mapped_column(String(30))
    resource_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False)  # open in_progress done
    due_date: Mapped[date | None] = mapped_column(Date)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class Decision(Tenant, Base):
    __tablename__ = "decisions"
    resource_type: Mapped[str] = mapped_column(String(30), nullable=False)
    resource_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    actor_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    decision: Mapped[str] = mapped_column(String(20), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str | None] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(Text)


class Bookmark(Tenant, Base):
    __tablename__ = "bookmarks"
    __table_args__ = (UniqueConstraint("workspace_id", "owner_id", "resource_type", "resource_id"),)
    owner_id: Mapped[uuid.UUID] = fk("users", nullable=False)
    resource_type: Mapped[str] = mapped_column(String(30), nullable=False)
    resource_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    label: Mapped[str] = mapped_column(String(300), default="", nullable=False)


# ---------------------------------------------------------------- platform
class Job(Tenant, Base):
    __tablename__ = "jobs"
    __table_args__ = (
        UniqueConstraint("workspace_id", "kind", "idempotency_key"),
        Index("ix_jobs_poll", "status", "run_after"),
    )
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)  # queued running succeeded failed cancelled
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    run_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    idempotency_key: Mapped[str | None] = mapped_column(String(200))
    progress: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    result: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuditLog(Tenant, Base):
    __tablename__ = "audit_logs"
    actor_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_type: Mapped[str | None] = mapped_column(String(40))
    resource_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    meta: Mapped[dict] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class AiUsage(Tenant, Base):
    __tablename__ = "ai_usage"
    user_id: Mapped[uuid.UUID | None] = fk("users", ondelete="SET NULL")
    provider: Mapped[str] = mapped_column(String(60), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    purpose: Mapped[str] = mapped_column(String(40), default="chat", nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cost_estimate: Mapped[float] = mapped_column(Float, default=0, nullable=False)
