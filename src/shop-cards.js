function createShopCardReader(root, index, debug) {
    let cards = [];
    let lastHover = "";

    function readHovered(ownedIds) {
        // Let the native mouse handlers keep control of the standard item tooltip.
        const card = cards.find(panel => panel.IsValid() && panel.BHasHoverStyle?.());
        const name = shopCardName(card);
        if (debug && name && name !== lastHover) {
            $.Msg("[ItemBuddy] Hovered " + name);
        }
        lastHover = name;
        const item = index.itemsByName.get(normalizeShopName(name));
        if (!name || shopCardIsOwned(card) || (item && ownedIds?.has(item.id))) {
            return null;
        }
        const isVariant = card.BHasClass("isCorrupted") || card.BHasClass("isEnhanced");
        return { name, card, item: isVariant ? null : item };
    }

    return {
        current: () => cards,
        refresh() { cards = root.FindChildrenWithClassTraverse("mod_view"); },
        readHovered,
    };
}
