function createHoverView(root, scene, container, index, debug) {
    const panel = container.FindChildTraverse("ItemBuddyHover");
    const title = panel.FindChildTraverse("ItemBuddyHoverTitle");
    const rating = panel.FindChildTraverse("ItemBuddyHoverRating");
    const summary = createOpponentLine(panel.FindChildTraverse("ItemBuddyHoverSummary"));
    const positionHover = createHoverPositioner(root, container, panel, debug);
    const renderInline = createInlineHover();
    let previousKey = "";
    let content = null;
    let presentation = "";

    function show(mode) {
        if (mode !== presentation) {
            // Invalidate the cache until both native class updates succeed.
            presentation = undefined;
            container.SetHasClass("ItemBuddyFloatingHover", mode === "floating");
            presentation = mode;
        }
    }

    function renderContent(hovered, match) {
        const { hero, enemies = [], minute } = match;
        const phaseIdx = typeof phaseForMinute === "function" ? phaseForMinute(minute) : null;
        const advice = itemHoverAdvice(index, hero, enemies, hovered.item, phaseIdx,
            { isCorrupted: hovered.isCorrupted });
        if (!advice.level) {
            return null;
        }
        title.text = hovered.name;
        setItemNameType(title, hovered.item);
        const baseLabel = advice.level === "Situational" && advice.opponents.length
            ? "Situational vs" : advice.level;
        const labelText = advice.suffix ? baseLabel + " (" + advice.suffix + ")" : baseLabel;
        rating.text = labelText;
        rating.visible = Boolean(labelText);
        rating.style.color = hoverRatingColor(advice.level);
        summary("", advice.opponents);
        return { ...advice, level: labelText };
    }

    function clear() {
        if (!previousKey) {
            return;
        }
        try {
            if (container.IsValid()) {
                show("");
            }
        } finally {
            renderInline(null, null);
        }
        previousKey = "";
        content = null;
    }

    function render(hovered, match) {
        const key = [hovered.name, hovered.item?.id, hovered.isCorrupted, match.hero?.id,
            ...match.enemies.map(enemy => enemy.id), match.minute].join("|");
        if (key !== previousKey) {
            content = renderContent(hovered, match);
            previousKey = key;
        }
        const tooltip = content ? findShopTooltip(scene, hovered, index) : null;
        const inline = renderInline(tooltip, content);
        const floating = content && !inline && positionHover(hovered.card, hovered.name, tooltip);
        show(inline ? "inline" : floating ? "floating" : "");
    }

    return { render, clear };
}
