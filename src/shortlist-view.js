function formatItemIconSrc(icon) {
    if (!icon) {
        return "";
    }
    if (icon.startsWith("s2r://") || icon.startsWith("file://")) {
        return icon;
    }
    return "s2r://panorama/images/" + icon.replace(/\.psd$/, "_psd.vtex");
}

function createShortlistView(container, selectEnemy, locateItem) {
    const byId = id => container.FindChildTraverse(id);
    const heading = byId("ItemBuddyMatch");
    const infoButton = byId("ItemBuddyInfo");
    const iconsButton = byId("ItemBuddyIcons");
    const roster = byId("ItemBuddyEnemies");
    const status = byId("ItemBuddyStatus");
    const list = byId("ItemBuddyPicks");
    const enemyButtons = new Map();
    let rosterKey = "";

    function make(type, parent, className, attributes) {
        const panel = attributes
            ? $.CreatePanel(type, parent, "", attributes)
            : $.CreatePanel(type, parent, "");
        panel.AddClass(className);
        return panel;
    }

    function label(parent, className) {
        const panel = make("Label", parent, className);
        panel.hittest = false;
        return panel;
    }

    const cards = Array.from({ length: SHORTLIST_LIMIT }, () => {
        const row = make("Button", list, "IbCard");
        const header = make("Panel", row, "IbCardHeader");
        header.hittest = false;
        const icon = make("Image", header, "IbItemIcon", { scaling: "stretch-to-fit-preserve-aspect" });
        icon.hittest = false;
        const name = label(header, "IbItemName");
        const cost = label(header, "IbItemCost");
        const card = {
            row,
            icon,
            name,
            cost,
            reason: createOpponentLine(make("Panel", row, "IbOpponentLine")),
            timing: label(row, "IbTiming"),
            item: null,
        };
        if (locateItem) {
            row.SetPanelEvent("onactivate", () => {
                if (card.item) {
                    locateItem(card.item);
                }
            });
            setShopTooltip(row, "Locate item in shop");
        }
        return card;
    });

    function renderRoster(enemies, selectedEnemy) {
        const nextKey = enemies.map(enemy => enemy.id + (enemy.disconnected ? ":dc" : "")).join(",");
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
                        button.SetHasClass("IbDisconnected", Boolean(enemy.disconnected));
                        setShopTooltip(button, enemy.disconnected ? enemy.name + " (Disconnected)" : enemy.name);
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

    function renderCard(card, pick, timing, showIcons, souls) {
        card.row.SetHasClass("ItemBuddyHidden", !pick);
        if (!pick) {
            card.item = null;
            return;
        }
        card.item = pick.item;
        const rawIcon = pick.item.icons?.find(src => src.includes("/items/")) || pick.item.icons?.[0];
        const iconSrc = showIcons ? formatItemIconSrc(rawIcon) : "";
        if (iconSrc) {
            card.icon.SetImage(iconSrc);
        }
        card.icon.SetHasClass("ItemBuddyHidden", !iconSrc);
        card.name.text = pick.item.name;
        setItemNameType(card.name, pick.item);

        const netCost = Number.isFinite(pick.netCost) ? pick.netCost : pick.item.cost;
        card.cost.text = formatSoulsCost(netCost, pick.hasOwnedComponent);
        card.cost.SetHasClass("ItemBuddyHidden", !card.cost.text);
        card.cost.SetHasClass("IbUpgrade", Boolean(pick.hasOwnedComponent));
        card.cost.SetHasClass("IbAffordable", Number.isFinite(souls) && netCost <= souls);

        const opponents = shownOpponents(pick);
        const caption = pick.rating === "Situational" && opponents.length ? "Situational vs" : pick.rating;
        card.reason(caption, opponents);
        card.timing.text = formatPurchaseTiming(timing);
        card.timing.SetHasClass("ItemBuddyHidden", !card.timing.text);
    }

    return {
        renderHeading(hero, context) {
            const caption = [hero?.name, context].filter(Boolean).join(" · ");
            if (heading.text !== caption) {
                heading.text = caption;
            }
        },

        render({ enemies, selectedEnemy, picks, timing, message, showInfo, showIcons, souls }) {
            renderRoster(enemies, selectedEnemy);
            const hasTiming = picks.some(pick => timing?.[pick.item.id]);
            infoButton.enabled = hasTiming;
            infoButton.SetHasClass("IbSelected", showInfo && hasTiming);
            iconsButton.SetHasClass("IbSelected", showIcons);
            status.text = message;
            status.SetHasClass("ItemBuddyHidden", !message);
            cards.forEach((card, slot) => {
                const pick = picks[slot];
                renderCard(card, pick, showInfo && pick ? timing?.[pick.item.id] : undefined, showIcons, souls);
            });
        },
    };
}
