"""Refresh ItemBuddy's offline snapshot from the public Deadlock API."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError

from deadlock_api import fetch
from rating import matchup_outcome, matchup_signal, measure, overall_outcome, overall_rating, purchase_tuple, win_rate
from snapshot import load_snapshot, save_snapshot
from timing import collect_purchase_timing


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "data" / "matchups.json"


def buyer_data(hero, window, hero_totals, matchups, valid_items):
    buyer = hero["id"]
    base_rows = fetch("analytics/item-stats", hero_ids=buyer, min_matches=100, **window)
    enemy_error = False
    try:
        enemy_rows = fetch("analytics/item-stats", hero_ids=buyer, bucket="enemy_hero",
                           min_matches=100, **window)
    except (URLError, TimeoutError) as error:
        # A single slow aggregate should not discard the verified data for
        # every other hero. Preserve the buyer's overall ratings.
        print(f"Matchup data unavailable for {hero['name']}: {error}", flush=True)
        enemy_rows = []
        enemy_error = True
    if buyer not in hero_totals:
        return buyer, {}, True
    entries = summarize_buyer(base_rows, enemy_rows, hero_totals[buyer], matchups.get(buyer, {}), valid_items)
    print(f"Refreshed {hero['name']} ({len(entries)} items)", flush=True)
    return buyer, entries, enemy_error


def summarize_buyer(base_rows, enemy_rows, hero_total, opponent_totals, valid_items):
    """Convert API aggregates to the per-buyer entries read by Panorama."""
    hero_win = win_rate(hero_total, "matches")
    entries = {}
    for row in base_rows:
        item = row["item_id"]
        if item not in valid_items:
            continue
        measurement = measure(purchase_tuple(row), hero_total["matches"], row.get("wins"))
        if measurement:
            entry = {"rating": overall_rating(measurement), "usual": measurement}
            outcome = overall_outcome(measurement, hero_win)
            if outcome == "good":
                entry["generallyGood"] = True
            elif outcome == "low":
                entry["low"] = True
            entries[item] = entry

    for row in enemy_rows:
        item = row["item_id"]
        enemy = row["bucket"]
        if item not in entries or enemy not in opponent_totals:
            continue
        hero_vs_enemy = opponent_totals[enemy]
        measurement = measure(purchase_tuple(row), hero_vs_enemy["matches_played"], row.get("wins"))
        entry = entries[item]
        signal = matchup_signal(measurement, entry["usual"])
        if signal:
            entry.setdefault("against", {})[enemy] = signal
        result = matchup_outcome(measurement, win_rate(hero_vs_enemy, "matches_played"), entry["usual"], hero_win)
        if result:
            # Store only actionable outcomes. Opponent buckets overlap, so
            # keep each sample tied to its enemy rather than pooling them.
            entry.setdefault("outcomes", {})[enemy] = [
                result, measurement["win"], measurement["buy"], measurement["count"]]
    return entries


def write_snapshot(output, days, end=None):
    # Use the same closed time window for both purchase numerators and match denominators.
    end = end or datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    start = end - timedelta(days=days)
    window = {
        "min_unix_timestamp": int(start.timestamp()),
        "max_unix_timestamp": int(end.timestamp()),
        "game_mode": "normal",
    }
    with ThreadPoolExecutor(max_workers=5) as pool:
        pending_heroes = pool.submit(fetch, "assets/heroes")
        pending_items = pool.submit(fetch, "assets/items", language="english")
        pending_totals = pool.submit(fetch, "analytics/hero-stats", **window)
        # Item buckets include every enemy on the team. The counter endpoint
        # defaults to lane opponents, so explicitly request the same population.
        pending_matchups = pool.submit(fetch, "analytics/hero-counter-stats", same_lane_filter="false", **window)
        heroes = [{"id": h["id"], "key": h["class_name"], "name": h["name"]}
                  for h in pending_heroes.result() if h["player_selectable"] and not h["disabled"]]
        items = {row["id"]: {"key": row["class_name"], "name": row["name"]}
                 for row in pending_items.result() if row["type"] == "upgrade"}
        totals = {row["hero_id"]: row for row in pending_totals.result()}
        matchups = defaultdict(dict)
        for row in pending_matchups.result():
            matchups[row["hero_id"]][row["enemy_hero_id"]] = row
        if not heroes or not items or not totals or not matchups:
            raise ValueError("API returned an empty catalog or population")

        jobs = [pool.submit(buyer_data, hero, window, totals, matchups, items) for hero in heroes]
        buyers = {}
        unavailable = []
        for hero, job in zip(heroes, jobs):
            try:
                buyer, entries, missed = job.result()
            except (URLError, TimeoutError) as error:
                print(f"Item data unavailable for {hero['name']}: {error}", flush=True)
                unavailable.append(hero["id"])
                continue
            buyers[buyer] = entries
            if missed:
                unavailable.append(buyer)
    if not any(item.get("against") for entries in buyers.values() for item in entries.values()):
        raise ValueError("No eligible matchup evidence found. Check the API data window and filters.")

    snapshot = {"from": start.isoformat(), "to": end.isoformat(), "scope": "enemy-team", "version": 3,
                "heroes": heroes, "items": items, "buyers": buyers, "unavailableMatchups": unavailable}
    snapshot["timing"] = collect_purchase_timing(snapshot, fetch)
    save_snapshot(output, snapshot)
    print(f"Wrote {output} with {len(snapshot['buyers'])} buyer heroes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=7, choices=range(1, 15), metavar="[1-14]")
    parser.add_argument("--end", type=datetime.fromisoformat, help="Reuse a snapshot window's ISO end time, including its offset")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--timing-only", action="store_true", help="Add timing to the existing snapshot")
    args = parser.parse_args()
    if args.end and args.end.utcoffset() is None:
        parser.error("--end needs a UTC offset")
    if args.timing_only:
        snapshot = load_snapshot(args.output)
        timing = collect_purchase_timing(snapshot, fetch)
        if not timing:
            parser.exit(1, "No purchase timing data was available. The existing snapshot was preserved.\n")
        snapshot["timing"] = {**snapshot.get("timing", {}), **timing}
        save_snapshot(args.output, snapshot)
        print(f"Wrote purchase timing to {args.output}", flush=True)
        parser.exit()
    write_snapshot(args.output, args.days, args.end)
