const ITEM_SLOTS = ["isWeapon", "isArmor", "isTech"];
const ITEM_TIERS = [1, 2, 3, 4];

function normalizeShopName(value) {
    // Normalize quotes and case with simple string rules since Panorama does not support full locale sorting.
    return String(value || "").toLowerCase().replace(/[’‘]/g, "'").trim();
}

function normalizeItemIcon(value) {
    return String(value || "").toLowerCase()
        .replace(/^(?:file:\/\/\{images\}\/|s2r:\/\/panorama\/images\/)/, "")
        .replace(/(?:_psd\.vtex(?:_c)?|\.psd)$/, "");
}

function panelSlotAndTier(panel) {
    if (!panel?.BHasClass) {
        return { slot: null, tier: null };
    }
    const slot = ITEM_SLOTS.find(value => panel.BHasClass(value)) || null;
    const tier = ITEM_TIERS.find(value => panel.BHasClass("isTier" + value) || panel.BHasClass("ModTier" + value)) || null;
    return { slot, tier };
}

function narrowCandidates(candidates, slot, tier) {
    if (!candidates?.length) {
        return [];
    }
    let filtered = candidates;
    if (slot) {
        const bySlot = filtered.filter(item => item.slot === slot);
        if (bySlot.length) {
            filtered = bySlot;
        }
    }
    if (tier) {
        const byTier = filtered.filter(item => item.tier === tier);
        if (byTier.length) {
            filtered = byTier;
        }
    }
    return filtered;
}

function createItemResolver(itemsByName, itemMetadata) {
    const byIcon = new Map();
    const byIconClass = new Map();

    function push(map, key, item) {
        if (!key) {
            return;
        }
        let list = map.get(key);
        if (!list) {
            list = [];
            map.set(key, list);
        }
        list.push(item);
    }

    for (const item of itemMetadata.values()) {
        for (const raw of item.icons || []) {
            push(byIcon, normalizeItemIcon(raw), item);
        }
        push(byIconClass, item.iconClass, item);
    }

    function resolveByVisuals(panel, iconNode, classNode) {
        const { slot, tier } = panelSlotAndTier(panel);
        const icon = normalizeItemIcon(iconNode?.src || iconNode?.GetAttributeString?.("src", ""));
        if (icon) {
            const hits = narrowCandidates(byIcon.get(icon), slot, tier);
            if (hits.length === 1) {
                return hits[0];
            }
        }
        if (classNode?.BHasClass) {
            for (const [iconClass, candidates] of byIconClass.entries()) {
                if (classNode.BHasClass(iconClass)) {
                    const hits = narrowCandidates(candidates, slot, tier);
                    if (hits.length === 1) {
                        return hits[0];
                    }
                }
            }
        }
        return null;
    }

    function resolveFromCard(card, fallbackName) {
        const iconNode = card?.FindChildTraverse?.("ModIconImage");
        const classNode = card?.FindChildrenWithClassTraverse?.("modIconContainer")?.[0]
            || card?.FindChildTraverse?.("modIconContainer")
            || card?.FindChildrenWithClassTraverse?.("mod_icon")?.[0];
        return resolveByVisuals(card, iconNode, classNode)
            || itemsByName.get(normalizeShopName(fallbackName))
            || null;
    }

    function resolveFromInventorySlot(slotPanel) {
        const iconNode = slotPanel?.FindChildTraverse?.("ModIconImage");
        const classNode = slotPanel?.FindChildTraverse?.("modIconContainer");
        return resolveByVisuals(slotPanel, iconNode, classNode);
    }

    function matchesTooltip(tooltip, hovered) {
        if (!tooltip?.IsValid?.()) {
            return false;
        }
        const modName = tooltip.FindChildTraverse?.("ModName")?.text;
        if (hovered.name && normalizeShopName(modName) === normalizeShopName(hovered.name)) {
            return true;
        }
        const iconClass = hovered.item?.iconClass;
        if (iconClass) {
            const image = tooltip.FindChildTraverse?.("ModImage");
            if (image?.BHasClass?.(iconClass) || image?.GetParent?.()?.BHasClass?.(iconClass)) {
                return true;
            }
        }
        return false;
    }

    return {
        resolveFromCard,
        resolveFromInventorySlot,
        matchesTooltip,
    };
}
