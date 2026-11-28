from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str):
    kwargs: dict = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    return create_engine(url, **kwargs)


engine = make_engine(get_settings().sqlalchemy_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db(attempts: int = 10, delay_seconds: float = 2.0) -> None:
    """Create tables, waiting for the database if it is still starting (Docker / Render cold start)."""
    import logging
    import time

    from sqlalchemy.exc import OperationalError

    from app import models  # noqa: F401  (registers tables)

    for attempt in range(1, attempts + 1):
        try:
            Base.metadata.create_all(bind=engine)
            _add_missing_columns()
            return
        except OperationalError as exc:
            if attempt == attempts:
                raise
            logging.getLogger("aayumitra").warning(
                "Database not ready (attempt %d/%d): %s", attempt, attempts, str(exc).splitlines()[0]
            )
            time.sleep(delay_seconds)


# Columns added after the first release. create_all() never alters existing tables, so add them here
# (idempotent, works on Postgres and SQLite). Replace with Alembic if the schema keeps growing.
_NEW_COLUMNS = {"users": {"gender": "VARCHAR(20)"}}


def _add_missing_columns() -> None:
    from sqlalchemy import inspect, text

    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in _NEW_COLUMNS.items():
            existing = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
