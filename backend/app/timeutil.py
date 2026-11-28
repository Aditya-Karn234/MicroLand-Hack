"""Time helpers.

Dose times are stored as *naive local wall-clock* datetimes in settings.app_timezone
(default Asia/Kolkata). "Metformin at 08:00" means 08:00 where the patient lives, and
naive values behave identically on SQLite (tests) and Postgres (production).
"""

from datetime import date, datetime, time

from app.config import get_settings


def now_local() -> datetime:
    return datetime.now(get_settings().tz).replace(tzinfo=None, microsecond=0)


def parse_hhmm(value: str) -> time:
    hh, mm = value.split(":")
    return time(int(hh), int(mm))


def slot_datetime(day: date, hhmm: str) -> datetime:
    return datetime.combine(day, parse_hhmm(hhmm))


def slot_for_time(hhmm: str) -> str:
    hour = parse_hhmm(hhmm).hour
    if 4 <= hour < 12:
        return "morning"
    if 12 <= hour < 17:
        return "afternoon"
    if 17 <= hour < 21:
        return "evening"
    return "bedtime"


def friendly_time(dt: datetime) -> str:
    """08:00 -> '8:00 AM' (for read-aloud text)."""
    return dt.strftime("%I:%M %p").lstrip("0")
