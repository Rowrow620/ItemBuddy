function findShopTooltip(scene, hovered, index) {
    if (!hovered) {
        return null;
    }
    const resolver = index?.resolver;
    const matches = tooltip => resolver
        ? resolver.matchesTooltip(tooltip, hovered)
        : tooltip?.IsValid() &&
            normalizeShopName(tooltip.FindChildTraverse("ModName")?.text) === normalizeShopName(hovered.name);
    const tooltip = scene.FindChildTraverse("PrimaryTooltipContainer");
    if (matches(tooltip) && tooltip.GetParent()?.BHasClass("TooltipVisible")) {
        return tooltip;
    }
    // More than one tooltip can exist while the game switches between items.
    const visible = scene.FindChildrenWithClassTraverse("TooltipVisible")
        .map(panel => panel.FindChild("PrimaryTooltipContainer")).find(matches);
    return visible || (matches(tooltip) ? tooltip : null);
}

function shopTooltipPriceRow(tooltip) {
    const header = tooltip?.FindChildTraverse("HeaderContents");
    return header?.FindChildrenWithClassTraverse("ModCostContainer")[0];
}
