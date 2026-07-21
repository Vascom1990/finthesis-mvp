"""Normalized cache store.

One provider-agnostic table holds the latest payload per (symbol, payload_type):

    symbol, source, as_of, payload_type, data{}

No vendor-specific JSON shape leaks past this layer, and swapping the source of a
field is a backend-only change (see financial-data-api-plan.md). `data` is opaque
JSON whose shape is owned by whichever caller writes that `payload_type`.
"""

from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, String, UniqueConstraint, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from db import Base


class CachedPayload(Base):
    __tablename__ = "cached_payloads"
    # One cached payload per (symbol, payload_type); writes upsert this row.
    __table_args__ = (
        UniqueConstraint("symbol", "payload_type", name="uq_symbol_payload_type"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    symbol: Mapped[str] = mapped_column(String(32), index=True)
    source: Mapped[str] = mapped_column(String(32))
    payload_type: Mapped[str] = mapped_column(String(32), index=True)
    as_of: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    data: Mapped[dict] = mapped_column(JSON)


def read_payload(db: Session, symbol: str, payload_type: str) -> CachedPayload | None:
    """Return the cached payload for (symbol, payload_type), or None if absent."""
    return db.execute(
        select(CachedPayload).where(
            CachedPayload.symbol == symbol,
            CachedPayload.payload_type == payload_type,
        )
    ).scalar_one_or_none()


def write_payload(
    db: Session,
    *,
    symbol: str,
    source: str,
    payload_type: str,
    data: dict,
) -> CachedPayload:
    """Upsert the latest payload for (symbol, payload_type) and stamp `as_of` now."""
    now = datetime.now(timezone.utc)
    row = read_payload(db, symbol, payload_type)
    if row is None:
        row = CachedPayload(
            symbol=symbol,
            source=source,
            payload_type=payload_type,
            as_of=now,
            data=data,
        )
        db.add(row)
    else:
        row.source = source
        row.as_of = now
        row.data = data
    db.commit()
    db.refresh(row)
    return row
