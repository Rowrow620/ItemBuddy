function createShopCardReader(root, index, debug) {
    const resolver = index.resolver || createItemResolver(index.itemsByName, index.itemMetadata);
    let cards = [];
    let lastHover = "";

    function readHovered(ownedIds) {
        // Let the native mouse handlers keep control of the standard item tooltip.
        const card = cards.find(panel => panel.IsValid() && panel.BHasHoverStyle?.());
        const name = shopCardName(card);
        const isCorrupted = Boolean(card?.BHasClass?.("isCorrupted"));
        const isEnhanced = Boolean(card?.BHasClass?.("isEnhanced"));
        const item = card ? resolver.resolveFromCard(card, name) : null;
        if (debug && (name || item) && (name || item?.name) !== lastHover) {
            $.Msg("[ItemBuddy] Hovered " + (name || item?.name));
        }
        lastHover = name || item?.name || "";
        if (!card || (!name && !item) || isEnhanced || shopCardIsOwned(card) || (item && ownedIds?.has(item.id))) {
            return null;
        }
        return {
            name: name || item?.name || "",
            card,
            item,
            isCorrupted,
        };
    }

    return {
        current: () => cards,
        refresh() { cards = root.FindChildrenWithClassTraverse("mod_view"); },
        readHovered,
    };
}
