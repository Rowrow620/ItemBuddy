function createHoverView(root, scene, container, index, debug) {
    const panel = container.FindChildTraverse("ItemBuddyHover");
    const title = panel.FindChildTraverse("ItemBuddyHoverTitle");
    const rating = panel.FindChildTraverse("ItemBuddyHoverRating");
    const summary = createOpponentLine(panel.FindChildTraverse("ItemBuddyHoverSummary"));
    const extra = createOpponentLine(panel.FindChildTraverse("ItemBuddyHoverExtra"));
    const stats = createOpponentLine(panel.FindChildTraverse("ItemBuddyHoverStats"));
    const positionHover = createHoverPositioner(root, container, panel, debug);
    const renderInline = createInlineHover();
    let previousKey = "";
    let content = null;
    let presentation = "";

    function show(mode) {
        if (mode !== presentation) {
            // Invalidate the cache until both native class updates succeed.
            presentation = undefined;
            container.SetHasClass("ItemBuddyInspecting", Boolean(mode));
            container.SetHasClass("ItemBuddyFloatingHover", mode === "floating");
            presentation = mode;
        }
    }

    function renderContent(hovered, match, showStats) {
        const { hero, enemies = [] } = match;
        const advice = itemHoverAdvice(index, hero, enemies, hovered.item);
        const evidenceText = showStats && advice.evidence ? formatHoverEvidence(advice.evidence) : "";
        if (!advice.level && !evidenceText) {
            return null;
        }
        title.text = hovered.name;
        setItemNameType(title, hovered.item);
        rating.text = advice.level;
        rating.visible = Boolean(advice.level);
        rating.style.color = hoverRatingColor(advice.level);
        summary("", advice.opponents);
        extra(advice.extra?.level || "", advice.extra?.opponents);
        const statsOpponent = showStats ? advice.statsOpponent : null;
        stats("", statsOpponent ? [statsOpponent] : [], evidenceText);
        return { ...advice, stats: evidenceText, statsOpponent };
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

    function render(hovered, match, showStats) {
        const key = [hovered.name, hovered.item?.id, match.hero?.id,
            ...match.enemies.map(enemy => enemy.id), showStats].join("|");
        if (key !== previousKey) {
            content = renderContent(hovered, match, showStats);
            previousKey = key;
        }
        const tooltip = content ? findShopTooltip(scene, hovered.name) : null;
        const inline = renderInline(tooltip, content);
        const floating = content && !inline && positionHover(hovered.card, hovered.name, tooltip);
        show(inline ? "inline" : floating ? "floating" : "");
    }

    return { render, clear };
}
