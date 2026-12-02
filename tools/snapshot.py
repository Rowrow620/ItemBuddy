"""Validate the offline data contract shared by the refresher and VPK builder."""

from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory

MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024


def require(condition, field):
    if not condition:
        raise ValueError(f"Invalid matchup snapshot field: {field}")


def integer(value, minimum=0, maximum=None):
    return type(value) is int and value >= minimum and (maximum is None or value <= maximum)


def keyed_records(value, field, allowed=None):
    require(isinstance(value, dict), field)
    records = {}
    for key, record in value.items():
        text = str(key)
        require(text.isascii() and text.isdecimal() and text[0] != "0", field)
        require(text not in records and (allowed is None or text in allowed), field)
        records[text] = record
    return records


def named_record(value):
    return isinstance(value, dict) and all(
        isinstance(value.get(key), str) and value[key].strip() for key in ("key", "name")
    )


def measurement(value):
    return (isinstance(value, dict) and integer(value.get("count"), 1) and
            integer(value.get("buy"), 0, 1000) and integer(value.get("minute")) and
            ("win" not in value or integer(value["win"], 0, 1000)))


def valid_outcome(sample):
    return (isinstance(sample, list) and len(sample) in (4, 5) and
            sample[0] in ("good", "low", "below", "neutral") and
            integer(sample[1], 0, 1000) and integer(sample[2], 0, 1000) and integer(sample[3], 1) and
            ((sample[0] == "below" and len(sample) == 5 and integer(sample[4], sample[1] + 1, 1000)) or
             (sample[0] != "below" and len(sample) == 4)))


def valid_phase_entry(sample):
    return (isinstance(sample, list) and len(sample) == 5 and
            integer(sample[0], 0, 1000) and integer(sample[1], 0, 1000) and
            integer(sample[2], 1) and integer(sample[3], 0, 1000) and integer(sample[4], 0))


def validate_buyer_entry(value, buyer, item, heroes, item_ids):
    field = f"buyers.{buyer}.{item}"
    require(isinstance(value, dict), field)
    require(value.get("rating") in ("Common", "Situational", "Rare"), f"{field}.rating")
    require(measurement(value.get("usual")), f"{field}.usual")
    for flag in ("generallyGood", "low"):
        require(flag not in value or type(value[flag]) is bool, f"{field}.{flag}")
    against = keyed_records(value.get("against", {}), f"{field}.against", heroes)
    for opponent, sample in against.items():
        require(measurement(sample) and integer(sample.get("score"), 1), f"{field}.against.{opponent}")
    outcomes = keyed_records(value.get("outcomes", {}), f"{field}.outcomes", heroes)
    for opponent, sample in outcomes.items():
        require(valid_outcome(sample), f"{field}.outcomes.{opponent}")
    if "phases" in value:
        phases = value["phases"]
        require(isinstance(phases, dict), f"{field}.phases")
        for col, sample in phases.items():
            require(col in ("0", "1", "2", "3") and valid_phase_entry(sample), f"{field}.phases.{col}")
    if "phaseOutcomes" in value:
        phase_outcomes = value["phaseOutcomes"]
        require(isinstance(phase_outcomes, dict), f"{field}.phaseOutcomes")
        for col, opp_map in phase_outcomes.items():
            require(col in ("0", "1", "2", "3"), f"{field}.phaseOutcomes.{col}")
            for opponent, sample in keyed_records(opp_map, f"{field}.phaseOutcomes.{col}", heroes).items():
                require(valid_outcome(sample), f"{field}.phaseOutcomes.{col}.{opponent}")
    if "edges" in value:
        edges = value["edges"]
        require(isinstance(edges, list), f"{field}.edges")
        for edge in edges:
            require(isinstance(edge, list) and len(edge) == 2 and
                    integer(edge[0], 1) and str(edge[0]) in item_ids and integer(edge[1], 1, 1000),
                    f"{field}.edges")
    for list_field in ("measured", "sparse"):
        if list_field in value:
            ids = value[list_field]
            require(isinstance(ids, list) and all(integer(eid, 1) and str(eid) in heroes for eid in ids),
                    f"{field}.{list_field}")


def valid_timing(note):
    return (isinstance(note, list) and len(note) in (2, 4) and all(integer(value) for value in note) and
            note[0] <= note[1] and (len(note) == 2 or note[1] < note[2] and note[3] <= 100))


def validate_snapshot(snapshot):
    require(isinstance(snapshot, dict), "root")
    if snapshot.get("scope") != "enemy-team" or snapshot.get("version") not in (3, 4):
        raise ValueError("Refresh the older matchup snapshot with python tools/stats.py.")
    try:
        start, end = (datetime.fromisoformat(snapshot[key]) for key in ("from", "to"))
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid matchup snapshot dates") from exc
    require(start.utcoffset() is not None and end.utcoffset() is not None and start < end, "date range")
    if "patch" in snapshot and snapshot["patch"] is not None:
        require(isinstance(snapshot["patch"], str), "patch")
        datetime.fromisoformat(snapshot["patch"])

    heroes = snapshot.get("heroes")
    require(isinstance(heroes, list) and bool(heroes), "heroes")
    require(all(named_record(hero) and integer(hero.get("id"), 1) for hero in heroes), "heroes")
    hero_ids = {str(hero["id"]) for hero in heroes}
    require(len(hero_ids) == len(heroes), "duplicate hero IDs")
    if "heroMatches" in snapshot:
        for hero, count in keyed_records(snapshot["heroMatches"], "heroMatches", hero_ids).items():
            require(integer(count, 0), f"heroMatches.{hero}")
    items = keyed_records(snapshot.get("items"), "items")
    require(bool(items) and all(named_record(item) for item in items.values()), "items")
    unavailable = snapshot.get("unavailableMatchups")
    require(isinstance(unavailable, list) and all(integer(hero, 1) and str(hero) in hero_ids for hero in unavailable),
            "unavailableMatchups")
    buyers = keyed_records(snapshot.get("buyers"), "buyers", hero_ids)
    buyer_items = {hero: keyed_records(entries, f"buyers.{hero}", items) for hero, entries in buyers.items()}
    require(any(buyer_items.values()), "buyers")
    for hero, entries in buyer_items.items():
        for item, entry in entries.items():
            validate_buyer_entry(entry, hero, item, hero_ids, items)
    for hero, notes in keyed_records(snapshot.get("timing", {}), "timing", buyers).items():
        for item, note in keyed_records(notes, f"timing.{hero}", buyer_items[hero]).items():
            require(valid_timing(note), f"timing.{hero}.{item}")
    return snapshot


def load_snapshot(path):
    with path.open("rb") as file:
        body = file.read(MAX_SNAPSHOT_BYTES + 1)
    if len(body) > MAX_SNAPSHOT_BYTES:
        raise ValueError("Matchup snapshot exceeded the size limit")
    return validate_snapshot(json.loads(body))


def save_snapshot(path, snapshot):
    validate_snapshot(snapshot)
    body = (json.dumps(snapshot, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii")
    if len(body) > MAX_SNAPSHOT_BYTES:
        raise ValueError("Matchup snapshot exceeded the size limit")
    path.parent.mkdir(parents=True, exist_ok=True)
    # Publish only a complete, validated file on the same volume.
    with TemporaryDirectory(dir=path.parent) as working:
        staged = Path(working) / path.name
        staged.write_bytes(body)
        staged.replace(path)
