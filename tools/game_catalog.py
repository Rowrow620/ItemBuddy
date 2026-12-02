"""Prepare the runtime catalog using the stock assets for the installed patch."""

import re

SLOT_CLASSES = {
    "EItemSlotType_WeaponMod": "isWeapon",
    "EItemSlotType_Armor": "isArmor",
    "EItemSlotType_Tech": "isTech",
}


def available_items(items, stock, prices):
    id_by_key = {item["key"]: item_id for item_id, item in items.items()}
    available = {}
    for item_id, item in items.items():
        data = stock.get(item["key"], {})
        tier = re.fullmatch(r"EModTier_([1-4])", data.get("m_iItemTier", ""))
        raw_disabled = data.get("m_bDisabled")
        disabled = raw_disabled is not None and str(raw_disabled).lower() not in {"false", "0"}
        raw_shopable = data.get("m_bShopable")
        shopable = raw_shopable is None or str(raw_shopable).lower() in {"true", "1"}
        if not tier or disabled or not shopable:
            continue
        icons = dict.fromkeys(data.get(field) for field in ("m_strShopIconLarge", "m_strAbilityImage"))
        components = [
            int(id_by_key[key]) for key in (data.get("m_vecComponentItems") or ())
            if key in id_by_key
        ]
        record = {
            **item, "cost": prices[int(tier[1])],
            "slot": SLOT_CLASSES.get(data.get("m_eItemSlotType")), "tier": int(tier[1]),
            "iconClass": data.get("m_strCSSClass"), "icons": [icon for icon in icons if icon],
        }
        if components:
            record["components"] = components
        available[item_id] = record
    return {
        item_id: {
            **record,
            **({"components": [cid for cid in record["components"] if str(cid) in available]}
               if "components" in record else {}),
        }
        for item_id, record in available.items()
    }


def filter_items_by_hero(entries, available):
    filtered = {}
    for hero, items in entries.items():
        hero_entries = {}
        for item, stats in items.items():
            if item not in available:
                continue
            if isinstance(stats, dict) and "edges" in stats:
                edges = [edge for edge in stats["edges"] if str(edge[0]) in available]
                stats = {**stats, "edges": edges} if edges else {k: v for k, v in stats.items() if k != "edges"}
            hero_entries[item] = stats
        filtered[hero] = hero_entries
    return filtered


def prepare_game_snapshot(snapshot, read_asset):
    stock_items = read_asset("scripts/abilities.vdata_c")
    prices = read_asset("scripts/generic_data.vdata_c")["m_nItemPricePerTier"]
    stock_heroes = read_asset("scripts/heroes.vdata_c")
    items = available_items(snapshot["items"], stock_items, prices)
    # Hero keys stay useful as the game changes localized names and texture filenames.
    heroes = [{**hero, "portrait": stock_heroes.get(hero["key"], {}).get("m_strIconImageSmall")}
              for hero in snapshot["heroes"]]
    return {
        "heroes": heroes,
        "heroMatches": snapshot.get("heroMatches", {}),
        "items": items,
        "buyers": filter_items_by_hero(snapshot["buyers"], items),
        "unavailableMatchups": snapshot["unavailableMatchups"],
        "timing": filter_items_by_hero(snapshot.get("timing", {}), items),
    }
