"""Summarize purchase-minute counts for the shop's Info view."""

from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from urllib.error import URLError

MIN_TIMED_PURCHASES = 100


def _ten_minute_summary(counts, start, total):
    late_start = start + 20
    late_count = sum(count for minute, count in counts.items() if minute >= late_start)
    if late_count >= total * 0.15:
        return [start, start + 9, late_start, round(100 * late_count / total)]
    return [start, start + 9]


def purchase_window(counts):
    """Return a compact [first minute, last minute, late minute, late %] note."""
    total = counts.total()
    if total < MIN_TIMED_PURCHASES:
        return None

    # A window can gain purchases only when its end reaches an occupied minute.
    starts = {max(0, minute - 4) for minute in counts}
    best_five = min(starts, key=lambda start: (-sum(counts[m] for m in range(start, start + 5)), start))
    five_count = sum(counts[m] for m in range(best_five, best_five + 5))
    if five_count >= total * 0.60:
        in_window = [m for m in range(best_five, best_five + 5) if counts[m]]
        return [in_window[0], in_window[-1]]

    ranges = Counter()
    for minute, count in counts.items():
        ranges[minute // 10 * 10] += count
    first = min(ranges, key=lambda start: (-ranges[start], start))
    if ranges[first] >= total * 0.45:
        return _ten_minute_summary(counts, first, total)

    ten_starts = {max(0, minute - 9) for minute in counts}
    best_ten = min(ten_starts, key=lambda start: (-sum(counts[m] for m in range(start, start + 10)), start))
    if sum(counts[m] for m in range(best_ten, best_ten + 10)) >= total * 0.45:
        return _ten_minute_summary(counts, best_ten, total)
    return None


def collect_purchase_timing(snapshot, fetch):
    """Use the same buyer heroes, time range and game mode as the matchups."""
    window = {
        "min_unix_timestamp": int(datetime.fromisoformat(snapshot["from"]).timestamp()),
        "max_unix_timestamp": int(datetime.fromisoformat(snapshot["to"]).timestamp()),
        "game_mode": "normal",
    }

    def for_hero(job):
        hero, entries = job
        item_ids = {str(item) for item in entries}
        try:
            rows = fetch("analytics/item-stats", hero_ids=hero, bucket="game_time_min",
                         min_matches=1, **window)
        except (URLError, TimeoutError) as error:
            print(f"Purchase timing unavailable for hero {hero}: {error}", flush=True)
            return hero, None
        counts = defaultdict(Counter)
        for row in rows:
            item = str(row["item_id"])
            minute = row["bucket"]
            if item in item_ids and isinstance(minute, int) and minute >= 0:
                counts[item][minute] += row["matches"]
        timing = {item: note for item, minutes in counts.items() if (note := purchase_window(minutes))}
        print(f"Purchase timing for hero {hero}: {len(timing)} items", flush=True)
        return hero, timing

    jobs = ((hero, entries) for hero, entries in snapshot["buyers"].items() if entries)
    with ThreadPoolExecutor(max_workers=3) as pool:
        return {hero: timing for hero, timing in pool.map(for_hero, jobs) if timing is not None}
