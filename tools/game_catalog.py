"""Prepare the runtime catalog using the stock assets for the installed patch."""

import re

SLOT_CLASSES = {
    "EItemSlotType_WeaponMod": "isWeapon",
    "EItemSlotType_Armor": "isArmor",
    "EItemSlotType_Tech": "isTech",
}


def available_items(items, stock, prices):
    available = {}
    for item_id, item in items.items():
        data = stock.get(item["key"], {})
        tier = re.fullmatch(r"EModTier_([1-4])", data.get("m_iItemTier", ""))
        if not tier or str(data.get("m_bDisabled", False)).lower() not in {"false", "0"}:
            continue
        icons = dict.fromkeys(data.get(field) for field in ("m_strAbilityImage", "m_strShopIconLarge"))
        available[item_id] = {
            **item, "cost": prices[int(tier[1])],
            "slot": SLOT_CLASSES.get(data.get("m_eItemSlotType")), "tier": int(tier[1]),
            "iconClass": data.get("m_strCSSClass"), "icons": [icon for icon in icons if icon],
        }
    return available


def filter_items_by_hero(entries, available):
    return {hero: {item: stats for item, stats in items.items() if item in available}
            for hero, items in entries.items()}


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
        "items": items,
        "buyers": filter_items_by_hero(snapshot["buyers"], items),
        "unavailableMatchups": snapshot["unavailableMatchups"],
        "timing": filter_items_by_hero(snapshot.get("timing", {}), items),
    }
