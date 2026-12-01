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


def validate_buyer_entry(value, buyer, item, heroes):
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
        require(isinstance(sample, list) and len(sample) == 4 and sample[0] in ("good", "low") and
                integer(sample[1], 0, 1000) and integer(sample[2], 0, 1000) and integer(sample[3], 1),
                f"{field}.outcomes.{opponent}")


def valid_timing(note):
    return (isinstance(note, list) and len(note) in (2, 4) and all(integer(value) for value in note) and
            note[0] <= note[1] and (len(note) == 2 or note[1] < note[2] and note[3] <= 100))


def validate_snapshot(snapshot):
    require(isinstance(snapshot, dict), "root")
    if (snapshot.get("scope"), snapshot.get("version")) != ("enemy-team", 3):
        raise ValueError("Refresh the older matchup snapshot with python tools/stats.py.")
    try:
        start, end = (datetime.fromisoformat(snapshot[key]) for key in ("from", "to"))
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Invalid matchup snapshot dates") from exc
    require(start.utcoffset() is not None and end.utcoffset() is not None and start < end, "date range")

    heroes = snapshot.get("heroes")
    require(isinstance(heroes, list) and bool(heroes), "heroes")
    require(all(named_record(hero) and integer(hero.get("id"), 1) for hero in heroes), "heroes")
    hero_ids = {str(hero["id"]) for hero in heroes}
    require(len(hero_ids) == len(heroes), "duplicate hero IDs")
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
            validate_buyer_entry(entry, hero, item, hero_ids)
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
