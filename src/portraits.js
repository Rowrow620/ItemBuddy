function addHeroPortrait(parent, hero) {
    // Heroes missing from the installed patch still have a readable name.
    const portrait = $.CreatePanel(hero.portrait ? "Image" : "Label", parent, "");
    if (hero.portrait) {
        portrait.AddClass("IbPortrait");
        portrait.SetImage(hero.portrait);
    } else {
        portrait.AddClass("IbPortraitFallback");
        portrait.text = hero.name;
    }
    portrait.hittest = false;
    return portrait;
}

function setShopTooltip(panel, text) {
    const show = () => $.DispatchEvent("CitadelUIShowTextTooltip", panel, text);
    const hide = () => $.DispatchEvent("CitadelUIHideTextTooltip", panel);
    panel.SetPanelEvent("onmouseover", show);
    panel.SetPanelEvent("onmouseout", hide);
}

function createOpponentLine(row) {
    function label() {
        const panel = $.CreatePanel("Label", row, "");
        panel.hittest = false;
        return panel;
    }
    const prefix = label();
    const portraits = $.CreatePanel("Panel", row, "");
    portraits.AddClass("IbOpponentIcons");
    portraits.hittest = false;
    let previousHeroes = "";

    return function renderOpponents(before, heroes = []) {
        prefix.text = before;
        prefix.SetHasClass("ItemBuddyHidden", !before);
        row.SetHasClass("ItemBuddyHidden", !before && !heroes.length);

        const key = heroes.map(hero => hero.id).join(",");
        if (previousHeroes !== key) {
            portraits.RemoveAndDeleteChildren();
            heroes.forEach(hero => addHeroPortrait(portraits, hero));
            previousHeroes = key;
        }
        portraits.SetHasClass("ItemBuddyHidden", !heroes.length);
    };
}
