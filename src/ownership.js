const INVENTORY_POCKETS = ["ModPurchasedPanelUniversal", "ModPurchasedPanelUniversalLocked"];
const INVENTORY_CATEGORIES = ["isWeapon", "isArmor", "isTech"];
const INVENTORY_TIERS = [1, 2, 3, 4];

function shopCardName(card) {
    return card?.FindChildrenWithClassTraverse("modName")?.[0]?.text || "";
}

function shopCardIsOwned(card) {
    return Boolean(card && !card.BHasClass("IgnoreOwnership") &&
        (card.BHasClass("owned") || card.BHasClass("usedAsComponent")));
}

function normalizeInventoryIcon(value) {
    return String(value || "").toLowerCase()
        .replace(/^(?:file:\/\/\{images\}\/|s2r:\/\/panorama\/images\/)/, "")
        .replace(/(?:_psd\.vtex(?:_c)?|\.psd)$/, "");
}

function createInventoryGroups(items) {
    const groups = new Map();
    for (const item of items.values()) {
        if (!item.slot || !item.tier) {
            continue;
        }
        const key = item.slot + item.tier;
        if (!groups.has(key)) {
            groups.set(key, []);
        }
        groups.get(key).push({ ...item, icons: (item.icons || []).map(normalizeInventoryIcon).filter(Boolean) });
    }
    return groups;
}

function inventorySlotItem(slot, groups) {
    const category = INVENTORY_CATEGORIES.find(value => slot.BHasClass(value));
    const tier = INVENTORY_TIERS.find(value => slot.BHasClass("isTier" + value));
    const items = groups.get(category + tier) || [];
    const image = slot.FindChildTraverse("ModIconImage");
    const icon = normalizeInventoryIcon(image?.src || image?.GetAttributeString("src", ""));
    if (icon) {
        const matches = items.filter(item => item.icons.includes(icon));
        if (matches.length === 1) {
            return matches[0];
        }
    }
    const tile = slot.FindChildTraverse("modIconContainer");
    const matches = tile ? items.filter(item => item.iconClass && tile.BHasClass(item.iconClass)) : [];
    // Some upgrades reuse the same native icon class. Exact shop cards can
    // confirm these items, but a shared inventory icon cannot distinguish them.
    return matches.length === 1 ? matches[0] : null;
}

function createOwnershipReader(root, index) {
    const groups = createInventoryGroups(index.itemMetadata);
    let hud = null;
    let local = null;

    function findLocalHUD() {
        if (local?.IsValid()) {
            return local;
        }
        for (let ancestor = root.GetParent(); ancestor; ancestor = ancestor.GetParent()) {
            local = ancestor.FindChildTraverse("LowerLeft");
            if (local) {
                hud = ancestor;
                break;
            }
        }
        return local;
    }

    return function readOwned(cards) {
        const owned = new Set();
        for (const card of cards) {
            if (card.IsValid() && shopCardIsOwned(card)) {
                const item = index.itemsByName.get(normalizeShopName(shopCardName(card)));
                if (item) {
                    owned.add(item.id);
                }
            }
        }

        // Local inventory stays available across shop tabs. Read only the
        // player's HUD slots and skip any inventory that may be spectated.
        const playerHUD = findLocalHUD();
        if (!playerHUD || ["spec_mode", "TeamSpectator", "dead"].some(state =>
            hud.BHasClass(state) || playerHUD.BAscendantHasClass(state))) {
            return owned;
        }
        for (const id of INVENTORY_POCKETS) {
            const pocket = playerHUD.FindChildTraverse(id);
            for (const slot of pocket?.FindChildrenWithClassTraverse("hasAbility") || []) {
                if (slot.paneltype === "CitadelModIcon") {
                    const item = inventorySlotItem(slot, groups);
                    if (item) {
                        owned.add(item.id);
                    }
                }
            }
        }
        return owned;
    };
}
