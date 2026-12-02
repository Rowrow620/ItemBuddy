const INVENTORY_POCKETS = ["ModPurchasedPanelUniversal", "ModPurchasedPanelUniversalLocked"];
const MAX_ITEM_SLOTS = 12;

function shopCardName(card) {
    return card?.FindChildrenWithClassTraverse("modName")?.[0]?.text || "";
}

function shopCardIsOwned(card) {
    return Boolean(card && !card.BHasClass("IgnoreOwnership") &&
        (card.BHasClass("owned") || card.BHasClass("usedAsComponent")));
}

function createOwnershipReader(root, index) {
    const resolver = index.resolver || createItemResolver(index.itemsByName, index.itemMetadata);
    let hud = null;
    let local = null;
    let cachedHudOwned = new Set();
    let cachedSlotCount = 0;
    let cachedSessionKey = "";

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

    function readPockets(container, pocketIds, owned) {
        let slotsUsed = 0;
        for (const id of pocketIds) {
            const pocket = container?.FindChildTraverse?.(id);
            for (const slot of pocket?.FindChildrenWithClassTraverse?.("hasAbility") || []) {
                if (slot.paneltype === "CitadelModIcon") {
                    slotsUsed += 1;
                    const item = resolver.resolveFromInventorySlot(slot);
                    if (item) {
                        owned.add(item.id);
                    }
                }
            }
        }
        return slotsUsed;
    }

    return function readOwned(cards, sessionKey = "", localPlayerPanel = null) {
        if (sessionKey && sessionKey !== cachedSessionKey) {
            cachedHudOwned = new Set();
            cachedSlotCount = 0;
            cachedSessionKey = sessionKey;
        }

        const owned = new Set();
        for (const card of cards) {
            if (card.IsValid() && shopCardIsOwned(card)) {
                const item = resolver.resolveFromCard(card, shopCardName(card));
                if (item) {
                    owned.add(item.id);
                }
            }
        }

        // Local inventory stays available across shop tabs. Read only the
        // player's HUD slots when alive and keep the last verified snapshot while dead.
        const playerHUD = findLocalHUD();
        const blocked = !playerHUD || ["spec_mode", "TeamSpectator", "dead"].some(state =>
            hud?.BHasClass?.(state) || playerHUD.BAscendantHasClass?.(state));
        if (blocked) {
            if (localPlayerPanel?.IsValid?.()) {
                const topBarOwned = new Set();
                const topBarSlots = readPockets(
                    localPlayerPanel.FindChildTraverse?.("PlayerModsContainer"),
                    ["mod_universal", "mod_universal_locked"],
                    topBarOwned
                );
                if (topBarSlots > 0) {
                    cachedHudOwned = topBarOwned;
                    cachedSlotCount = topBarSlots;
                }
            }
            for (const id of cachedHudOwned) {
                owned.add(id);
            }
            return { ownedIds: owned, slotsUsed: Math.max(owned.size, cachedSlotCount) };
        }

        const liveHudOwned = new Set();
        const slotsUsed = readPockets(playerHUD, INVENTORY_POCKETS, liveHudOwned);
        cachedHudOwned = liveHudOwned;
        cachedSlotCount = slotsUsed;
        for (const id of liveHudOwned) {
            owned.add(id);
        }
        return { ownedIds: owned, slotsUsed: Math.max(owned.size, slotsUsed) };
    };
}
