from typing import Generator
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import JSON
from sqlalchemy.dialects.postgresql import JSONB

from app.core.config import get_settings

settings = get_settings()

# Dialect-safe JSONB type: uses native JSONB on PostgreSQL and JSON on SQLite fallback
JSONBType = JSON().with_variant(JSONB(), "postgresql")

is_sqlite = settings.DATABASE_URL.startswith("sqlite")

engine_kwargs = {"pool_pre_ping": True}
if is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_size"] = 10
    engine_kwargs["max_overflow"] = 20

engine = create_engine(settings.DATABASE_URL, **engine_kwargs)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def apply_db_security_context(db: Session, user_id: str | None, role: str | None, admin_scope_id: str | None) -> None:
    """
    Security extensibility hook:
    When running on PostgreSQL with Row-Level Security (RLS) policies enabled in future
    hardening phases, session-local variables bind mandatory access control directly inside PG.
    Safe no-op on SQLite.
    """
    if not is_sqlite and user_id and role:
        db.execute(
            text(
                "SELECT set_config('app.current_user_id', :uid, true), "
                "set_config('app.current_role', :role, true), "
                "set_config('app.current_admin_scope', :scope, true)"
            ),
            {"uid": str(user_id), "role": str(role), "scope": str(admin_scope_id or "")},
        )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
