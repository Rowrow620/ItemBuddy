function shortlistStatus(match, picks, unavailableMatchups) {
    if (!match.hero) {
        return "Current hero unavailable.";
    }
    if (!match.enemies.length && match.mode !== "Sandbox") {
        return "Enemy lineup unavailable.";
    }
    if (!Number.isFinite(match.minute) && match.mode !== "Sandbox") {
        return "Waiting for game to start.";
    }
    if (unavailableMatchups.includes(match.hero.id)) {
        return "Showing general picks for " + match.hero.name + ".";
    }
    if (Number.isFinite(match.slotsUsed) && match.slotsUsed >= MAX_ITEM_SLOTS && picks.length) {
        return "Slots full (12/12) — prioritizing component upgrades.";
    }
    if (match.uncatalogedEnemies > 0) {
        return match.uncatalogedEnemies + " enemy hero(es) missing from snapshot.";
    }
    return picks.length ? "" : "No remaining picks for this matchup.";
}

function createShortlistController(container, index, locateItem) {
    const { snapshot } = index;
    let match = { enemies: [] };
    let matchKey = "";
    let selectedEnemy = 0;
    let showInfo = false;
    let showIcons = true;
    const view = createShortlistView(container, id => {
        selectedEnemy = id;
        refreshControls();
    }, locateItem);

    function refresh() {
        const { hero, enemies, minute, ownedIds, slotsUsed, souls, friendlyNetWorth, enemyNetWorth, mode } = match;
        if (selectedEnemy && !enemies.some(enemy => enemy.id === selectedEnemy)) {
            selectedEnemy = 0;
        }
        const narrowed = selectedEnemy ? enemies.filter(enemy => enemy.id === selectedEnemy) : enemies;
        const effectiveMinute = Number.isFinite(minute) ? minute : (mode === "Sandbox" ? 0 : minute);
        const picks = matchupShortlist(index, hero, narrowed, effectiveMinute, ownedIds, {
            slotsUsed,
            souls,
            friendlyNetWorth,
            enemyNetWorth,
            allowEmptyEnemies: mode === "Sandbox",
        });
        view.render({
            enemies,
            selectedEnemy,
            picks,
            souls,
            showInfo,
            showIcons,
            timing: snapshot.timing?.[hero?.id],
            message: shortlistStatus(match, picks, snapshot.unavailableMatchups),
        });
    }

    const refreshControls = guardShopTask("shortlist controls", refresh, () => {
        matchKey = "";
        container.AddClass("ItemBuddyShortlistUnavailable");
    });

    function setMatch(next) {
        match = next;
        const caption = match.mode || (match.pregame ? "Pre-game " + match.clock : match.clock);
        view.renderHeading(match.hero, caption);
        const key = JSON.stringify([
            match.hero?.id,
            match.enemies.map(enemy => [enemy.id, enemy.disconnected ? 1 : 0, Math.floor((enemy.souls || 0) / 1000)]),
            match.minute,
            match.slotsUsed,
            Number.isFinite(match.souls) ? Math.floor(match.souls / 200) : null,
            Array.from(match.ownedIds || []).sort(),
            match.uncatalogedEnemies,
            match.mode,
        ]);
        if (key !== matchKey) {
            refresh();
            matchKey = key;
        }
    }

    const byId = id => container.FindChildTraverse(id);
    byId("ItemBuddyInfo").SetPanelEvent("onactivate", () => {
        showInfo = !showInfo;
        refreshControls();
    });
    byId("ItemBuddyIcons").SetPanelEvent("onactivate", () => {
        showIcons = !showIcons;
        refreshControls();
    });
    view.renderHeading(null, "");
    refresh();
    return { setMatch };
}
