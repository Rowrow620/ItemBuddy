const SHORTLIST_LIMIT = 3;

function normalizeShopName(value) {
    // Use ordinal comparisons in Panorama, which does not provide working ICU collation.
    return String(value || "").toLowerCase().replace(/[’‘]/g, "'").trim();
}

function createMatchupIndex(snapshot, catalog) {
    const heroNames = new Map(snapshot.heroes.map(hero => [normalizeShopName(hero.name), hero]));
    const itemsByName = new Map();
    const itemMetadata = new Map();
    for (const [id, item] of Object.entries(snapshot.items)) {
        const counters = new Set((catalog.counters?.[item.key] || [])
            .map(name => heroNames.get(normalizeShopName(name))?.id).filter(Boolean));
        const entry = { ...item, id: Number(id), counters };
        const name = normalizeShopName(item.name);
        // Duplicate names are safer to leave unresolved than to assign the wrong item.
        itemsByName.set(name, itemsByName.has(name) ? null : entry);
        itemMetadata.set(entry.id, entry);
    }
    return {
        snapshot,
        heroNames,
        itemsByName,
        itemMetadata,
    };
}

function generalItemRating(entry) {
    if (entry?.low) {
        return "Low pick / low win";
    }
    if (entry?.generallyGood) {
        return "Generally good";
    }
    if (entry?.rating === "Common" && entry.usual) {
        return "Common";
    }
    return Number.isFinite(entry?.usual?.win) ? "Situational" : "";
}

function itemMatchups(index, hero, enemies, item) {
    const entry = hero && item && index.snapshot.buyers[hero.id]?.[item.id];
    const matches = enemies.map(enemy => {
        const evidence = entry?.against?.[enemy.id];
        const knownCounter = item?.counters?.has(enemy.id);
        // The shortlist uses known counters and changes in purchase frequency.
        // Hover ratings also consider historical win results.
        return knownCounter || evidence ? {
            enemy, evidence, level: knownCounter ? "good" : "situational",
            score: evidence?.score || 0,
        } : null;
    }).filter(Boolean).sort((a, b) =>
        Number(b.level === "good") - Number(a.level === "good") || b.score - a.score);
    const rating = matches[0]?.level === "good" ? "Good against"
        : matches.length ? "Situational" : generalItemRating(entry) || (entry?.usual ? "Situational" : "Limited data");
    return { rating, item, matches, usual: entry?.usual };
}

function shownOpponents(advice) {
    const level = advice.matches[0]?.level;
    return advice.matches.filter(hit => hit.level === level)
        .map(hit => hit.enemy);
}

function matchupShortlist(index, hero, enemies, minute, ownedIds = new Set()) {
    if (!hero || !enemies.length || !Number.isFinite(minute)) {
        return [];
    }
    const entries = index.snapshot.buyers[hero.id] || {};
    const picks = Object.keys(entries).map(key => {
        const item = index.itemMetadata.get(Number(key));
        if (!item?.cost || ownedIds.has(item.id)) {
            return null;
        }
        const advice = itemMatchups(index, hero, enemies, item);
        if (!advice.usual || (!advice.matches.length && (entries[key].rating === "Rare" || entries[key].low))) {
            return null;
        }
        const opponent = advice.matches[0];
        const typicalMinute = opponent?.evidence?.minute ?? advice.usual.minute;
        // A typical buy date is a timing hint. Favor items bought around now
        // or in the next couple of minutes and penalize far-future items more.
        const remaining = typicalMinute - (minute + 2);
        const timing = Math.abs(remaining) * (remaining > 0 ? 8 : 4);
        // Opponent cohorts can overlap, so use the best signal and a bounded
        // bonus for coverage. General buys fill gaps when evidence is sparse.
        const strength = opponent
            ? (opponent.level === "good" ? 22 : 13) +
                Math.min(opponent.score, 130) * 0.23 + Math.min(advice.matches.length - 1, 3) * 3
            : 0;
        const score = strength - timing + Math.min(advice.usual.buy, 450) * 0.035;
        return { advice, score };
    }).filter(Boolean);
    picks.sort((a, b) => b.score - a.score || a.advice.item.cost - b.advice.item.cost);
    return picks.slice(0, SHORTLIST_LIMIT).map(pick => pick.advice);
}
