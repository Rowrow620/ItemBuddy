function createShortlistView(container, selectEnemy) {
    const byId = id => container.FindChildTraverse(id);
    const heading = byId("ItemBuddyMatch");
    const infoButton = byId("ItemBuddyInfo");
    const statsButton = byId("ItemBuddyDetails");
    const roster = byId("ItemBuddyEnemies");
    const status = byId("ItemBuddyStatus");
    const list = byId("ItemBuddyPicks");
    const enemyButtons = new Map();
    let rosterKey = "";

    function make(type, parent, className) {
        const panel = $.CreatePanel(type, parent, "");
        panel.AddClass(className);
        return panel;
    }

    function label(parent, className) {
        const panel = make("Label", parent, className);
        panel.hittest = false;
        return panel;
    }

    const cards = Array.from({ length: SHORTLIST_LIMIT }, () => {
        const row = make("Panel", list, "IbCard");
        return {
            row,
            name: label(row, "IbItemName"),
            reason: createOpponentLine(make("Panel", row, "IbOpponentLine")),
            timing: label(row, "IbTiming"),
            stats: label(row, "IbStats"),
        };
    });

    function renderRoster(enemies, selectedEnemy) {
        const nextKey = enemies.map(enemy => enemy.id).join(",");
        // Keep the existing buttons on timer and filter updates to preserve focus.
        if (nextKey !== rosterKey) {
            roster.RemoveAndDeleteChildren();
            enemyButtons.clear();
            if (enemies.length) {
                for (const enemy of [null, ...enemies]) {
                    const id = enemy?.id ?? 0;
                    const button = make("Button", roster, "IbButton");
                    if (enemy) {
                        addHeroPortrait(button, enemy);
                        setShopTooltip(button, enemy.name);
                    } else {
                        label(button, "IbButtonText").text = "All";
                    }
                    button.SetPanelEvent("onactivate", () => selectEnemy(id));
                    enemyButtons.set(id, button);
                }
            }
            rosterKey = nextKey;
        }
        enemyButtons.forEach((button, id) => button.SetHasClass("IbSelected", selectedEnemy === id));
    }

    function renderCard(card, pick, timing, showStats) {
        card.row.SetHasClass("ItemBuddyHidden", !pick);
        if (!pick) {
            return;
        }
        card.name.text = pick.item.name;
        setItemNameType(card.name, pick.item);
        const caption = pick.rating === "Situational" && pick.matches.length ? "Situational vs" : pick.rating;
        card.reason(caption, shownOpponents(pick));
        card.timing.text = formatPurchaseTiming(timing);
        card.timing.SetHasClass("ItemBuddyHidden", !card.timing.text);
        if (showStats) {
            card.stats.text = formatItemBuddyEvidence(pick.matches[0]?.evidence || pick.usual);
        }
        card.stats.SetHasClass("ItemBuddyHidden", !showStats);
    }

    return {
        renderHeading(hero, context) {
            const caption = [hero?.name, context].filter(Boolean).join(" · ");
            if (heading.text !== caption) {
                heading.text = caption;
            }
        },

        render({ enemies, selectedEnemy, picks, timing, message, showInfo, showStats }) {
            renderRoster(enemies, selectedEnemy);
            const hasTiming = picks.some(pick => timing?.[pick.item.id]);
            infoButton.enabled = hasTiming;
            infoButton.SetHasClass("IbSelected", showInfo && hasTiming);
            statsButton.SetHasClass("IbSelected", showStats);
            status.text = message;
            status.SetHasClass("ItemBuddyHidden", !message);
            cards.forEach((card, slot) => {
                const pick = picks[slot];
                renderCard(card, pick, showInfo && pick ? timing?.[pick.item.id] : undefined, showStats);
            });
        },
    };
}
