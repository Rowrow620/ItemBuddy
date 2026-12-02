"""Refresh ItemBuddy's offline snapshot from the public Deadlock API."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError

from deadlock_api import fetch, fetch_json, fetch_object
from patches import resolve_window_start
from phases import PHASES, phase_matchup_outcomes, phase_query_params, summarize_flow
from rating import (
    LOW_PURCHASE_RATE,
    MIN_GOOD_BUY_RATE,
    MIN_OUTCOME_PURCHASES,
    matchup_outcome,
    matchup_signal,
    measure,
    overall_outcome,
    overall_rating,
    phase_adjusted_low,
    purchase_tuple,
    underperforms_outcome,
    win_rate,
)
from snapshot import load_snapshot, save_snapshot
from timing import collect_purchase_timing


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "data" / "matchups.json"
COMMON_ITEM_QUERY = {"corrupted_items": "include"}


def _tier_baselines(base_rows, valid_items):
    """Find the hero's average win rate per item price tier so expensive late items do not look artificially strong."""
    totals = defaultdict(lambda: [0, 0])
    for row in base_rows:
        item = row.get("item_id")
        if item not in valid_items:
            continue
        tier = valid_items[item].get("tier")
        matches = row.get("matches", 0)
        wins = row.get("wins", 0)
        if tier and isinstance(matches, int) and isinstance(wins, int) and 0 <= wins <= matches:
            totals[tier][0] += wins
            totals[tier][1] += matches
    return {
        tier: round(1000 * wins / count)
        for tier, (wins, count) in totals.items()
        if count > 0
    }


def _fetch_phase_matchups(buyer, window, phase_pops, valid_items):
    """Collect matchup wins and losses separately for each game stage."""
    per_item = defaultdict(dict)
    for phase_idx, start_s, end_s, _ in PHASES:
        pop = phase_pops.get(phase_idx)
        if not pop or buyer not in pop[0]:
            continue
        query = phase_query_params(window, start_s, end_s)
        try:
            overall = fetch("analytics/item-stats", hero_ids=buyer, min_matches=100, **COMMON_ITEM_QUERY, **query)
            enemy = fetch("analytics/item-stats", hero_ids=buyer, bucket="enemy_hero", min_matches=50,
                          **COMMON_ITEM_QUERY, **query)
        except (URLError, TimeoutError) as error:
            print(f"Phase {phase_idx} matchup data unavailable for hero {buyer}: {error}", flush=True)
            continue
        outcomes = phase_matchup_outcomes(overall, enemy, pop[0][buyer], pop[1].get(buyer, {}), valid_items)
        for item_id, opp_map in outcomes.items():
            if opp_map:
                per_item[item_id][str(phase_idx)] = opp_map
    return dict(per_item)


def buyer_data(hero, window, hero_totals, matchups, valid_items, phase_pops=None):
    buyer = hero["id"]
    base_rows = fetch("analytics/item-stats", hero_ids=buyer, min_matches=100, **COMMON_ITEM_QUERY, **window)
    enemy_error = False
    try:
        enemy_rows = fetch("analytics/item-stats", hero_ids=buyer, bucket="enemy_hero",
                           min_matches=50, **COMMON_ITEM_QUERY, **window)
    except (URLError, TimeoutError) as error:
        print(f"Matchup data unavailable for {hero['name']}: {error}", flush=True)
        enemy_rows = []
        enemy_error = True

    flow_payload = None
    try:
        flow_payload = fetch_object("analytics/item-flow-stats", hero_ids=buyer, min_matches=100, **window)
    except (URLError, TimeoutError, ValueError) as error:
        print(f"Flow data unavailable for {hero['name']}: {error}", flush=True)

    if buyer not in hero_totals:
        return buyer, {}, True

    phase_outcomes = _fetch_phase_matchups(buyer, window, phase_pops, valid_items) if phase_pops else {}
    entries = summarize_buyer(
        base_rows,
        enemy_rows,
        hero_totals[buyer],
        matchups.get(buyer, {}),
        valid_items,
        flow_payload=flow_payload,
        phase_outcomes=phase_outcomes,
    )
    print(f"Refreshed {hero['name']} ({len(entries)} items)", flush=True)
    return buyer, entries, enemy_error


def _filter_phase_outcomes(raw_phase_outcomes, entry):
    """Ignore late low-pick warnings on early core items, and drop good tags on traps or rare picks."""
    usual_buy = entry["usual"]["buy"]
    overall_low = bool(entry.get("low"))
    phases = entry.get("phases") or {}
    filtered = {}
    for col_key, opp_map in raw_phase_outcomes.items():
        col_num = int(col_key)
        peaked_earlier = any(int(p) < col_num and node[0] >= LOW_PURCHASE_RATE for p, node in phases.items())
        suppress_low = usual_buy >= LOW_PURCHASE_RATE or peaked_earlier
        kept = {}
        for enemy_id, evidence in opp_map.items():
            kind = evidence[0]
            if kind == "good" and (overall_low or max(usual_buy, evidence[2]) < MIN_GOOD_BUY_RATE):
                continue
            if kind == "low" and suppress_low:
                continue
            kept[enemy_id] = evidence
        if kept:
            filtered[col_key] = kept
    return filtered


def summarize_buyer(base_rows, enemy_rows, hero_total, opponent_totals, valid_items,
                    flow_payload=None, phase_outcomes=None):
    """Convert API aggregates to the per-buyer entries read by Panorama."""
    hero_win = win_rate(hero_total, "matches")
    tier_baselines = _tier_baselines(base_rows, valid_items)
    flow_phases, flow_good, flow_edges = summarize_flow(flow_payload, valid_items)
    phase_outcomes = phase_outcomes or {}
    entries = {}

    for row in base_rows:
        item = row["item_id"]
        if item not in valid_items:
            continue
        measurement = measure(purchase_tuple(row), hero_total["matches"], row.get("wins"))
        if not measurement:
            continue
        entry = {"rating": overall_rating(measurement), "usual": measurement}
        item_meta = valid_items[item]
        tier_baseline = tier_baselines.get(item_meta.get("tier"), hero_win)
        if item in flow_phases:
            if item in flow_good:
                entry["generallyGood"] = True
            elif (phase_adjusted_low(flow_phases[item], measurement) or
                  overall_outcome(measurement, hero_win) == "low"):
                entry["low"] = True
            entry["phases"] = flow_phases[item]
        else:
            outcome = overall_outcome(measurement, tier_baseline)
            if outcome == "good":
                entry["generallyGood"] = True
            elif outcome == "low":
                entry["low"] = True
        if item in flow_edges:
            entry["edges"] = flow_edges[item]
        if item in phase_outcomes:
            cleaned_phases = _filter_phase_outcomes(phase_outcomes[item], entry)
            if cleaned_phases:
                entry["phaseOutcomes"] = cleaned_phases
        entries[item] = entry

    enemy_by_item = defaultdict(dict)
    for row in enemy_rows:
        enemy_by_item[row["item_id"]][row["bucket"]] = row

    all_opponents = list(opponent_totals)
    for item_id, entry in entries.items():
        opp_rows = enemy_by_item.get(item_id, {})
        measured_ids = []
        sparse_ids = []
        for enemy in all_opponents:
            row = opp_rows.get(enemy)
            hero_vs_enemy = opponent_totals[enemy]
            measurement = measure(purchase_tuple(row), hero_vs_enemy["matches_played"], row.get("wins")) if row else None
            if measurement and "win" in measurement and measurement["count"] >= MIN_OUTCOME_PURCHASES:
                measured_ids.append(enemy)
            else:
                sparse_ids.append(enemy)
            if not row:
                continue
            baseline = win_rate(hero_vs_enemy, "matches_played")
            signal = matchup_signal(measurement, entry["usual"], baseline, hero_win)
            if signal:
                entry.setdefault("against", {})[enemy] = signal
            if measurement is None or "win" not in measurement or baseline is None:
                continue
            result = matchup_outcome(measurement, baseline, entry["usual"], hero_win)
            if result is None:
                result = underperforms_outcome(measurement, baseline, entry["usual"], hero_win)
            if result is None:
                continue
            evidence = [result, measurement["win"], measurement["buy"], measurement["count"]]
            if result == "below":
                evidence.append(baseline)
            entry.setdefault("outcomes", {})[enemy] = evidence
        # Save whichever enemy list is shorter; an empty sparse list means every enemy had enough matches.
        if sparse_ids and len(measured_ids) <= len(sparse_ids):
            entry["measured"] = measured_ids
        else:
            entry["sparse"] = sparse_ids
    return entries


def _fetch_phase_populations(pool, window):
    """Fetch hero and matchup baselines using only games that lasted at least as long as each stage."""
    pending = {}
    for phase_idx, _, _, min_duration_s in PHASES:
        query = window if min_duration_s <= 0 else {**window, "min_duration_s": min_duration_s}
        pending[phase_idx] = (
            pool.submit(fetch, "analytics/hero-stats", **query),
            pool.submit(fetch, "analytics/hero-counter-stats", same_lane_filter="false", **query),
        )
    populations = {}
    for phase_idx, (tot_job, opp_job) in pending.items():
        try:
            tot_map = {row["hero_id"]: row for row in tot_job.result()}
            opp_map = defaultdict(dict)
            for row in opp_job.result():
                opp_map[row["hero_id"]][row["enemy_hero_id"]] = row
            populations[phase_idx] = (tot_map, dict(opp_map))
        except (URLError, TimeoutError) as error:
            print(f"Phase {phase_idx} baseline unavailable: {error}", flush=True)
    return populations


def write_snapshot(output, days, end=None, min_badge=None, use_phases=True, patch_aware=True):
    # Use the same closed time window for both purchase numerators and match denominators.
    end = end or datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    if patch_aware:
        start, latest_patch = resolve_window_start(end, days, fetch_json)
    else:
        start, latest_patch = end - timedelta(days=days), None
    window = {
        "min_unix_timestamp": int(start.timestamp()),
        "max_unix_timestamp": int(end.timestamp()),
        "game_mode": "normal",
    }
    if min_badge is not None:
        window["min_average_badge"] = min_badge

    with ThreadPoolExecutor(max_workers=4) as pool:
        pending_heroes = pool.submit(fetch, "assets/heroes")
        pending_items = pool.submit(fetch, "assets/items", language="english")
        pending_totals = pool.submit(fetch, "analytics/hero-stats", **window)
        # Item buckets include every enemy on the team. The counter endpoint
        # defaults to lane opponents, so explicitly request the same population.
        pending_matchups = pool.submit(fetch, "analytics/hero-counter-stats", same_lane_filter="false", **window)
        phase_pops = _fetch_phase_populations(pool, window) if use_phases else None

        heroes = [{"id": h["id"], "key": h["class_name"], "name": h["name"]}
                  for h in pending_heroes.result() if h["player_selectable"] and not h["disabled"]]
        items = {
            row["id"]: {"key": row["class_name"], "name": row["name"], "tier": row.get("item_tier")}
            for row in pending_items.result()
            if (row["type"] == "upgrade" and not row.get("disabled") and
                row.get("shopable", True) and row.get("item_tier") in (1, 2, 3, 4))
        }
        totals = {row["hero_id"]: row for row in pending_totals.result()}
        matchups = defaultdict(dict)
        for row in pending_matchups.result():
            matchups[row["hero_id"]][row["enemy_hero_id"]] = row
        if not heroes or not items or not totals or not matchups:
            raise ValueError("API returned an empty catalog or population")

        jobs = [pool.submit(buyer_data, hero, window, totals, matchups, items, phase_pops) for hero in heroes]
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

    if not any(item.get("against") or item.get("outcomes") for entries in buyers.values() for item in entries.values()):
        raise ValueError("No eligible matchup evidence found. Check the API data window and filters.")

    # Strip build-only helper fields (tier) before saving snapshot schema.
    saved_items = {item_id: {"key": meta["key"], "name": meta["name"]} for item_id, meta in items.items()}
    hero_matches = {
        hero["id"]: totals[hero["id"]]["matches"]
        for hero in heroes
        if hero["id"] in totals and isinstance(totals[hero["id"]].get("matches"), int)
    }
    snapshot = {
        "from": start.isoformat(),
        "to": end.isoformat(),
        "scope": "enemy-team",
        "version": 4,
        "heroes": heroes,
        "heroMatches": hero_matches,
        "items": saved_items,
        "buyers": buyers,
        "unavailableMatchups": unavailable,
    }
    if latest_patch is not None:
        snapshot["patch"] = latest_patch.isoformat()
    snapshot["timing"] = collect_purchase_timing(snapshot, fetch)
    save_snapshot(output, snapshot)
    print(f"Wrote {output} with {len(snapshot['buyers'])} buyer heroes", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=7, choices=range(1, 15), metavar="[1-14]")
    parser.add_argument("--end", type=datetime.fromisoformat, help="Reuse a snapshot window's ISO end time, including its offset")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--min-badge", type=int, default=None, help="Optional minimum average badge level filter")
    parser.add_argument("--no-phases", action="store_true", help="Skip per-phase enemy matchup queries")
    parser.add_argument("--no-patch-cutoff", action="store_true", help="Do not clamp window start to latest major patch")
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
    write_snapshot(
        args.output,
        args.days,
        args.end,
        min_badge=args.min_badge,
        use_phases=not args.no_phases,
        patch_aware=not args.no_patch_cutoff,
    )
