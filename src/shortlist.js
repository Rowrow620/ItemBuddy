function shortlistStatus(match, picks, unavailableMatchups) {
    if (!match.hero) {
        return "Current hero unavailable.";
    }
    if (!match.enemies.length) {
        return "Enemy lineup unavailable.";
    }
    if (!Number.isFinite(match.minute)) {
        return "Waiting for the match clock.";
    }
    if (unavailableMatchups.includes(match.hero.id)) {
        return "Showing general picks for " + match.hero.name + ".";
    }
    return picks.length ? "" : "No remaining picks for this matchup.";
}

function createShortlistController(container, index) {
    const { snapshot } = index;
    let match = { enemies: [] };
    let matchKey = "";
    let selectedEnemy = 0;
    let showInfo = false;
    let showStats = false;
    const view = createShortlistView(container, id => {
        selectedEnemy = id;
        refreshControls();
    });

    function refresh() {
        const { hero, enemies, minute, ownedIds } = match;
        if (selectedEnemy && !enemies.some(enemy => enemy.id === selectedEnemy)) {
            selectedEnemy = 0;
        }
        const narrowed = selectedEnemy ? enemies.filter(enemy => enemy.id === selectedEnemy) : enemies;
        const picks = matchupShortlist(index, hero, narrowed, minute, ownedIds);
        view.render({
            enemies, selectedEnemy, picks, showInfo, showStats,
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
        // The heading uses seconds. Only whole minutes can change the picks.
        view.renderHeading(match.hero, match.mode || match.clock);
        const key = JSON.stringify([match.hero?.id, match.enemies.map(enemy => enemy.id),
            match.minute, Array.from(match.ownedIds).sort()]);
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
    byId("ItemBuddyDetails").SetPanelEvent("onactivate", () => {
        showStats = !showStats;
        refreshControls();
    });
    view.renderHeading(null, "");
    refresh();
    return { setMatch, showStats: () => showStats };
}
