function createInlineHover() {
    let panel;
    let priceRow;
    let renderPrimary;
    let renderExtra;
    let statsRow;
    let statsPortrait;
    let stats;
    let previous;

    function add(type, parent, style) {
        return $.CreatePanel(type, parent, "", { style, hittest: "false", hittestchildren: "false" });
    }

    function fillPortraits(parent, heroes) {
        parent.RemoveAndDeleteChildren();
        heroes.forEach(hero => {
            const icon = addHeroPortrait(parent, hero);
            icon.style.marginLeft = "5px";
            if (hero.portrait) {
                icon.style.width = "21px";
                icon.style.height = "21px";
            } else {
                icon.style.fontSize = "13px";
                icon.style.color = "#d0d1d7";
            }
        });
    }

    function addRatingLine(parent) {
        const line = add("Panel", parent, "flow-children: right-wrap; max-width: 236px; horizontal-align: center;");
        const label = add("Label", line, "font-size: 15px; font-weight: semi-bold; vertical-align: center; text-align: center;");
        const icons = add("Panel", line, "flow-children: right; vertical-align: center;");
        return result => {
            line.visible = Boolean(result);
            if (result) {
                label.text = result.level;
                label.style.color = hoverRatingColor(result.level);
                label.style.minWidth = result.opponents.length ? "0px" : "76px";
                fillPortraits(icons, result.opponents);
            }
        };
    }

    function attach(row) {
        priceRow = null;
        // Let the native price row lay out the card, including at different
        // resolutions. Only this new child is styled or updated.
        panel = add("Panel", row, "flow-children: down; max-width: 256px; margin-left: 12px; " +
            "padding: 4px 9px; vertical-align: center; background-color: #131416; " +
            "border: 1px solid #383a3e; border-radius: 3px; font-family: Jost, sans;");
        renderPrimary = addRatingLine(panel);
        renderExtra = addRatingLine(panel);
        statsRow = add("Panel", panel, "flow-children: right-wrap; max-width: 236px; horizontal-align: center;");
        statsPortrait = add("Panel", statsRow, "margin-right: 4px; vertical-align: center;");
        stats = add("Label", statsRow, "font-size: 13px; max-width: 236px; color: #a4a7b0; vertical-align: center; text-align: center;");
        priceRow = row;
        previous = null;
    }

    return function renderInline(tooltip, content) {
        const row = content && shopTooltipPriceRow(tooltip);
        if (!panoramaRect(row)) {
            if (panel?.IsValid() && panel.visible) {
                panel.visible = false;
            }
            return false;
        }
        if (!panel?.IsValid() || priceRow !== row) {
            if (panel?.IsValid()) {
                panel.visible = false;
                panel.DeleteAsync(0);
            }
            attach(row);
        }
        if (previous !== content) {
            renderPrimary(content.level ? content : null);
            renderExtra(content.extra);
            fillPortraits(statsPortrait, content.statsOpponent ? [content.statsOpponent] : []);
            statsPortrait.visible = Boolean(content.statsOpponent);
            stats.text = content.stats;
            statsRow.visible = Boolean(stats.text);
            previous = content;
        }
        if (!panel.visible) {
            panel.visible = true;
        }
        return true;
    };
}
