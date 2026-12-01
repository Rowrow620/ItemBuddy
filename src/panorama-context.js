function readMatchClock(value) {
    const clock = /^([0-9]+):([0-5][0-9])$/.exec(String(value ?? "").trim());
    return clock
        ? { minute: Number(clock[1]), display: clock[1].padStart(2, "0") + ":" + clock[2] }
        : { minute: null, display: "" };
}

function readShopMode(root, topBar) {
    const hasClass = className => [root, topBar].some(panel =>
        panel?.BHasClass?.(className) || panel?.BAscendantHasClass?.(className));
    if (hasClass("connectedToHeroTesting")) {
        return "Sandbox";
    }
    return hasClass("connectedToHideout") || !topBar ? "Lobby" : "";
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
        return { localHero: null, enemies: [], enemyPanels: 0 };
    }
    const opponents = firstLocal ? secondTeam : firstTeam;
    const heroes = opponents.map(readHero).filter(Boolean);
    return {
        localHero: readHero(firstLocal || secondLocal),
        enemies: Array.from(new Map(heroes.map(hero => [hero.id, hero])).values()),
        enemyPanels: opponents.length,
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

    return function readMatch(ownedIds) {
        const shop = root.FindChildTraverse("Shop");
        const heroLabel = root.FindChildTraverse("ItemBuddyShopHero");
        const top = findTopBar();
        const { localHero, enemies, enemyPanels } = readMatchRoster(top, namedHero);
        const candidates = [root, shop, root.FindChildTraverse("ShopModsContainer"),
            root.FindChildTraverse("ShopModListsContainer"), root.FindChildTraverse("HeroScenePanel")];
        const hero = localHero || index.heroNames.get(normalizeShopName(heroLabel?.text)) ||
            index.snapshot.heroes.find(entry => candidates.some(panel => panel?.BHasClass(entry.key)));
        const rawClock = top?.FindChildTraverse("GameTime")?.text;
        const { minute, display: clock } = readMatchClock(rawClock);
        const mode = readShopMode(root, top);
        if (debug) {
            const state = JSON.stringify({ hero: hero?.name, enemies: enemies.map(entry => entry.name),
                minute, clock: rawClock, mode, shopLabel: heroLabel?.text, topBarFound: !!top,
                enemyPanels, owned: ownedIds.size });
            if (state !== previousContext) {
                $.Msg("[ItemBuddy] " + state);
                previousContext = state;
            }
        }
        return { hero, enemies, minute, clock, mode, ownedIds };
    };
}

function createShopContext(root, index, debug) {
    const readOwned = createOwnershipReader(root, index);
    const readMatch = createMatchHudReader(root, index, debug);
    const cards = createShopCardReader(root, index, debug);
    return {
        refreshCards: cards.refresh,
        readHovered: cards.readHovered,
        readMatch: () => readMatch(readOwned(cards.current())),
    };
}
