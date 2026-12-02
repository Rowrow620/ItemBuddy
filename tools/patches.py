"""Use recent patch dates so stats only include games after the latest major update."""

from datetime import datetime, timedelta, timezone
from urllib.error import URLError


def parse_patch_dates(raw_dates):
    """Read ISO patch timestamps and sort them in UTC."""
    parsed = []
    for entry in raw_dates or ():
        if not isinstance(entry, str):
            continue
        try:
            stamp = datetime.fromisoformat(entry)
        except ValueError:
            continue
        if stamp.utcoffset() is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        parsed.append(stamp.astimezone(timezone.utc))
    return sorted(parsed)


def patch_window_start(end, days, patch_dates, min_post_patch_days=2):
    """Move the start date forward to the latest major patch when enough days have passed."""
    fallback = end - timedelta(days=days)
    recent = [stamp for stamp in patch_dates if stamp < end]
    if not recent:
        return fallback, None
    latest = recent[-1]
    if latest <= fallback:
        return fallback, latest
    if end - latest >= timedelta(days=min_post_patch_days):
        return latest.replace(minute=0, second=0, microsecond=0), latest
    return fallback, latest


def resolve_window_start(end, days, fetch_json_fn, min_post_patch_days=2):
    """Fetch major patch dates and return (start_datetime, latest_patch_datetime)."""
    try:
        raw = fetch_json_fn("patches/big-days")
    except (URLError, TimeoutError, ValueError):
        return end - timedelta(days=days), None
    return patch_window_start(end, days, parse_patch_dates(raw), min_post_patch_days=min_post_patch_days)
