function readMatchClock(value) {
    const raw = String(value ?? "").trim();
    const pregame = /^-([0-9]+):([0-5][0-9])$/.exec(raw);
    if (pregame) {
        return {
            minute: 0,
            display: "-" + pregame[1].padStart(2, "0") + ":" + pregame[2],
            pregame: true,
        };
    }
    const clock = /^([0-9]+):([0-5][0-9])$/.exec(raw);
    return clock
        ? { minute: Number(clock[1]), display: clock[1].padStart(2, "0") + ":" + clock[2], pregame: false }
        : { minute: null, display: "", pregame: false };
}

function parseSoulsValue(raw) {
    const clean = String(raw ?? "").replace(/<[^>]*>/g, "").replace(/,/g, "").trim();
    if (!clean) {
        return null;
    }
    const scaled = /^([0-9]+(?:\.[0-9]+)?)\s*k$/i.exec(clean);
    if (scaled) {
        return Math.round(Number(scaled[1]) * 1000);
    }
    const exact = /^([0-9]+)$/.exec(clean);
    return exact ? Number(exact[1]) : null;
}

function readShopMode(root, topBar) {
    const hasClass = className => [root, topBar].some(panel =>
        panel?.BHasClass?.(className) || panel?.BAscendantHasClass?.(className));
    if (hasClass("connectedToHeroTesting")) {
        return "Sandbox";
    }
    return hasClass("connectedToHideout") || !topBar ? "Lobby" : "";
}

function isShopContextSuppressed(root) {
    if (["gEditingBuilds", "shopStateItemDraft"].some(token =>
        root?.BHasClass?.(token) || root?.BAscendantHasClass?.(token))) {
        return true;
    }
    for (let node = root; node; node = node.GetParent?.()) {
        if (node.paneltype === "CitadelTrainingPage") {
            return true;
        }
    }
    return false;
}

function readMatchRoster(topBar, readHero) {
    const teamPlayers = id => topBar?.FindChildTraverse(id)?.FindChildTraverse("PlayersContainer")?.Children() || [];
    const firstTeam = teamPlayers("TeamFriendly");
    const secondTeam = teamPlayers("TeamEnemy");
    const firstLocal = firstTeam.find(player => player.BHasClass("LocalPlayer"));
    const secondLocal = secondTeam.find(player => player.BHasClass("LocalPlayer"));

    // The panel IDs are fixed team slots. Find our player before choosing
    // the opposite slot, and wait when the HUD hasn't identified our side.
    if (Boolean(firstLocal) === Boolean(secondLocal)) {
        return {
            localHero: null,
            enemies: [],
            enemyPanels: 0,
            uncatalogedEnemies: 0,
            friendlyNetWorth: null,
            enemyNetWorth: null,
        };
    }

    const friendlyPanels = firstLocal ? firstTeam : secondTeam;
    const opponentPanels = firstLocal ? secondTeam : firstTeam;
    const sumTeamSouls = panels => {
        let sum = 0;
        let seen = 0;
        for (const panel of panels) {
            const souls = parseSoulsValue(panel?.FindChildTraverse?.("SoulsValue")?.text);
            if (Number.isFinite(souls)) {
                sum += souls;
                seen += 1;
            }
        }
        return seen ? sum : null;
    };

    const byId = new Map();
    let uncatalogedEnemies = 0;
    for (const panel of opponentPanels) {
        const hero = readHero(panel);
        if (!hero) {
            uncatalogedEnemies += 1;
            continue;
        }
        const souls = parseSoulsValue(panel?.FindChildTraverse?.("SoulsValue")?.text);
        const disconnected = Boolean(panel?.BHasClass?.("Disconnected") || panel?.BHasClass?.("Abandoned"));
        const existing = byId.get(hero.id);
        if (!existing || (existing.disconnected && !disconnected)) {
            byId.set(hero.id, { ...hero, souls, disconnected });
        }
    }

    const localPanel = firstLocal || secondLocal || null;
    return {
        localHero: readHero(localPanel),
        localPanel,
        enemies: Array.from(byId.values()),
        enemyPanels: opponentPanels.length,
        uncatalogedEnemies,
        friendlyNetWorth: sumTeamSouls(friendlyPanels),
        enemyNetWorth: sumTeamSouls(opponentPanels),
    };
}

function createMatchHudReader(root, index, debug) {
    const heroesById = new Map(index.snapshot.heroes.map(hero => [hero.id, hero]));
    let topBar = null;
    let previousContext = "";

    function findTopBar() {
        if (topBar?.IsValid()) {
            return topBar;
        }
        topBar = null;
        // The stock shop and top bar are siblings beneath the HUD. Dashboard
        // shop views have no top bar and may only expose the current hero.
        let ancestor = root.GetParent();
        for (let level = 0; ancestor && level < 6; level += 1) {
            topBar = ancestor.FindChildTraverse("TopBar");
            if (topBar) {
                break;
            }
            ancestor = ancestor.GetParent();
        }
        return topBar;
    }

    function namedHero(panel) {
        const badge = panel?.FindChildTraverse("HeroBadge");
        const fromBadge = heroesById.get(Number(badge?.heroid));
        if (fromBadge) {
            return fromBadge;
        }
        const label = panel?.FindChildrenWithClassTraverse("HeroName")?.[0];
        const fromLabel = index.heroNames.get(normalizeShopName(label?.text));
        if (fromLabel) {
            return fromLabel;
        }
        return index.snapshot.heroes.find(hero => panel?.BHasClass(hero.key) || badge?.BHasClass(hero.key));
    }

    return function readMatch(readOwnedFn) {
        const shop = root.FindChildTraverse("Shop");
        const heroLabel = root.FindChildTraverse("ItemBuddyShopHero");
        const top = findTopBar();
        const roster = readMatchRoster(top, namedHero);
        const candidates = [root, shop, root.FindChildTraverse("ShopModsContainer"),
            root.FindChildTraverse("ShopModListsContainer"), root.FindChildTraverse("HeroScenePanel")];
        const hero = roster.localHero || index.heroNames.get(normalizeShopName(heroLabel?.text)) ||
            index.snapshot.heroes.find(entry => candidates.some(panel => panel?.BHasClass(entry.key)));
        const rawClock = top?.FindChildTraverse("GameTime")?.text;
        const { minute, display: clock, pregame } = readMatchClock(rawClock);
        const mode = readShopMode(root, top);
        const souls = parseSoulsValue(root.FindChildTraverse("hudCurGoldLabel")?.text);
        const sessionKey = (hero?.id || "") + ":" + mode;
        const { ownedIds, slotsUsed } = readOwnedFn(sessionKey, roster.localPanel);

        if (debug) {
            const state = JSON.stringify({
                hero: hero?.name,
                enemies: roster.enemies.map(entry => entry.name),
                minute,
                clock: rawClock,
                mode,
                souls,
                friendlyNW: roster.friendlyNetWorth,
                enemyNW: roster.enemyNetWorth,
                slotsUsed,
                uncatalogedEnemies: roster.uncatalogedEnemies,
                topBarFound: !!top,
                enemyPanels: roster.enemyPanels,
                owned: ownedIds.size,
            });
            if (state !== previousContext) {
                $.Msg("[ItemBuddy] " + state);
                previousContext = state;
            }
        }
        return {
            hero,
            enemies: roster.enemies,
            uncatalogedEnemies: roster.uncatalogedEnemies,
            minute,
            clock,
            pregame,
            mode,
            souls,
            friendlyNetWorth: roster.friendlyNetWorth,
            enemyNetWorth: roster.enemyNetWorth,
            ownedIds,
            slotsUsed,
        };
    };
}

function createShopContext(root, index, debug) {
    const readOwned = createOwnershipReader(root, index);
    const readMatch = createMatchHudReader(root, index, debug);
    const cards = createShopCardReader(root, index, debug);
    return {
        refreshCards: cards.refresh,
        readHovered: cards.readHovered,
        readMatch: () => readMatch((sessionKey, localPanel) => readOwned(cards.current(), sessionKey, localPanel)),
    };
}
