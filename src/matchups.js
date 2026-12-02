const SHORTLIST_LIMIT = 3;
const COUNTER_RATING = "Counters";
const LIMITED_RATING = "Not Enough Data";
const RARELY_BOUGHT_RATING = "Rarely bought";
const AVOIDED_BUY_RATE = 5;
const MIN_COUNTER_BUY_RATE = 30;
const MIN_PHASE_ADOPTION_RATE = 40;
const MIN_PHASE_LIFT_RATE = 30;
const MIN_PHASE_GG_RATE = 150;
const MIN_HEALTHY_OVERALL_BUY = 50;
const MIN_SAMPLED_HERO_MATCHES = 5000;

function createMatchupIndex(snapshot) {
    const heroNames = new Map(snapshot.heroes.map(hero => [normalizeShopName(hero.name), hero]));
    const itemsByName = new Map();
    const itemMetadata = new Map();
    for (const [id, item] of Object.entries(snapshot.items)) {
        const entry = { ...item, id: Number(id) };
        const name = normalizeShopName(item.name);
        // Duplicate names are safer to leave unresolved than to assign the wrong item.
        itemsByName.set(name, itemsByName.has(name) ? null : entry);
        itemMetadata.set(entry.id, entry);
    }
    const resolver = typeof createItemResolver === "function"
        ? createItemResolver(itemsByName, itemMetadata)
        : null;
    const upgradesByComp = typeof buildUpgradeGraph === "function"
        ? buildUpgradeGraph(itemMetadata)
        : new Map();
    return {
        snapshot,
        heroNames,
        itemsByName,
        itemMetadata,
        upgradesByComp,
        resolver,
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
    if (entry?.rating === "Rare" && entry.usual) {
        return entry.usual.buy < AVOIDED_BUY_RATE ? RARELY_BOUGHT_RATING : "Rare";
    }
    return Number.isFinite(entry?.usual?.win) ? "Situational" : "";
}

function matchupEvidence(purchases, outcome) {
    if (!outcome) {
        return purchases;
    }
    const [, win, buy, count, baseline] = outcome;
    return { ...purchases, win, buy, count, baseline };
}

function weakMatchup(outcome) {
    return outcome?.[0] === "low" || outcome?.[0] === "below";
}

function effectiveOutcome(entry, enemyId, phaseIdx = null) {
    if (phaseIdx !== null && phaseIdx !== undefined) {
        const phaseMap = entry?.phaseOutcomes?.[String(phaseIdx)];
        if (phaseMap && Object.prototype.hasOwnProperty.call(phaseMap, enemyId)) {
            return phaseMap[enemyId];
        }
    }
    return entry?.outcomes?.[enemyId];
}

function enemyThreatWeights(enemies) {
    const weights = new Map();
    const richSouls = enemies.map(e => e.souls).filter(Number.isFinite);
    if (richSouls.length < 2) {
        for (const enemy of enemies) {
            weights.set(enemy.id, 1);
        }
        return weights;
    }
    const mean = richSouls.reduce((sum, value) => sum + value, 0) / richSouls.length;
    const threshold = Math.max(mean * 1.15, mean + 1500);
    for (const enemy of enemies) {
        weights.set(enemy.id, Number.isFinite(enemy.souls) && enemy.souls >= threshold ? 1.35 : 1);
    }
    return weights;
}

function eligibleCounterOutcome(entry, outcome) {
    if (outcome?.[0] !== "good" || entry?.low) {
        return false;
    }
    const usualBuy = entry?.usual?.buy ?? 0;
    const matchBuy = Number.isFinite(outcome[2]) ? outcome[2] : 0;
    return Math.max(usualBuy, matchBuy) >= MIN_COUNTER_BUY_RATE;
}

function isPhaseOnlyLow(entry, enemyId, phaseIdx, outcome) {
    if (outcome?.[0] !== "low" || phaseIdx === null || phaseIdx === undefined || entry?.low) {
        return false;
    }
    if (entry?.outcomes?.[enemyId]?.[0] === "low") {
        return false;
    }
    return Boolean(entry?.generallyGood || entry?.rating === "Common" || (entry?.usual?.buy || 0) >= MIN_HEALTHY_OVERALL_BUY);
}

function itemMatchups(index, hero, enemies, item, phaseIdx = null) {
    const entry = hero && item && index.snapshot.buyers[hero.id]?.[item.id];
    const matches = enemies.map(enemy => {
        const purchases = entry?.against?.[enemy.id];
        const outcome = effectiveOutcome(entry, enemy.id, phaseIdx);
        const isGood = eligibleCounterOutcome(entry, outcome);
        if (weakMatchup(outcome) || (!purchases && !isGood)) {
            return null;
        }
        return {
            enemy,
            evidence: matchupEvidence(purchases, outcome),
            level: isGood ? "good" : "situational",
            score: purchases?.score ?? 0,
        };
    }).filter(Boolean).sort((a, b) =>
        Number(b.level === "good") - Number(a.level === "good") || b.score - a.score);
    const rating = matches[0]?.level === "good" ? COUNTER_RATING
        : matches.length ? "Situational" : generalItemRating(entry) || (entry?.usual ? "Situational" : LIMITED_RATING);
    return { rating, item, matches, usual: entry?.usual };
}

function shownOpponents(advice) {
    const level = advice.matches[0]?.level;
    return advice.matches.filter(hit => hit.level === level)
        .map(hit => hit.enemy);
}

function _effectiveTypicalMinute(advice, timingWindow, minute) {
    const matchupMinute = advice.matches[0]?.evidence?.minute;
    if (Number.isFinite(matchupMinute)) {
        return matchupMinute;
    }
    const usualMinute = advice.usual?.minute;
    // Use the tight 5-minute purchase peak when rare late buys pull the overall average later,
    // while keeping 0-4 min spawn items ahead at minute 0-1.
    if (Array.isArray(timingWindow) && timingWindow.length === 2 && (timingWindow[1] - timingWindow[0]) <= 4) {
        const peakMinute = Math.round((timingWindow[0] + timingWindow[1]) / 2);
        if (Number.isFinite(usualMinute) && (minute >= 2 || usualMinute - peakMinute >= 3)) {
            return Math.min(usualMinute, peakMinute);
        }
    }
    return usualMinute;
}

function _timingPenalty(entry, advice, minute, phaseIdx, timingWindow = null) {
    const phaseNode = phaseIdx !== null && entry.phases?.[String(phaseIdx)];
    const typicalMinute = _effectiveTypicalMinute(advice, timingWindow, minute);
    if (!Number.isFinite(typicalMinute)) {
        return 0;
    }
    const remaining = typicalMinute - (minute + 2);
    const fullPenalty = !entry.phases
        ? Math.abs(remaining) * (remaining > 0 ? 8 : 4)
        : Math.min(32, Math.abs(remaining) * (remaining > 0 ? 5.5 : 3));
    let penalty = fullPenalty;
    if (phaseNode) {
        const phaseCap = Math.min(6, Math.abs(remaining) * 0.5);
        // Only shrink the timing penalty once enough players actually buy this item in the current match stage.
        const adoption = Math.min(1, (phaseNode[0] || 0) / MIN_PHASE_ADOPTION_RATE);
        penalty = phaseCap * adoption + fullPenalty * (1 - adoption);
    }
    // Keep 0-3 min starting items ahead of 6m+ buys inside the broad 0-9 min stage.
    if (minute <= 4 && typicalMinute > minute + 3) {
        return Math.max(penalty, remaining * 1.8);
    }
    return penalty;
}

function _selectUniqueShortlist(picks, itemMetadata) {
    if (typeof itemsShareUpgradeLine !== "function") {
        return picks.slice(0, SHORTLIST_LIMIT).map(pick => pick.advice);
    }
    const chosen = [];
    const deferred = [];
    for (const pick of picks) {
        if (chosen.some(prev => itemsShareUpgradeLine(pick.advice.item.id, prev.advice.item.id, itemMetadata))) {
            deferred.push(pick);
            continue;
        }
        chosen.push(pick);
        if (chosen.length === SHORTLIST_LIMIT) {
            break;
        }
    }
    while (chosen.length < SHORTLIST_LIMIT && deferred.length) {
        chosen.push(deferred.shift());
    }
    return chosen.map(pick => pick.advice);
}

function matchupShortlist(index, hero, enemies, minute, ownedIds = new Set(), context = {}) {
    if (!hero || !Number.isFinite(minute)) {
        return [];
    }
    if (!enemies.length && !context.allowEmptyEnemies) {
        return [];
    }
    const active = enemies.filter(enemy => !enemy.disconnected);
    const activeEnemies = active.length ? active : enemies;
    const weights = enemyThreatWeights(activeEnemies);
    const phaseIdx = typeof phaseForMinute === "function" ? phaseForMinute(minute) : null;
    const entries = index.snapshot.buyers[hero.id] || {};
    const upgradesByComp = index.upgradesByComp ||
        (typeof buildUpgradeGraph === "function" ? buildUpgradeGraph(index.itemMetadata) : null);
    const teamBehind = Number.isFinite(context.friendlyNetWorth) && Number.isFinite(context.enemyNetWorth) &&
        context.enemyNetWorth > 0 && context.friendlyNetWorth < context.enemyNetWorth * 0.9;

    const picks = Object.entries(entries).map(([key, entry]) => {
        const item = index.itemMetadata.get(Number(key));
        if (!item?.cost || ownedIds.has(item.id)) {
            return null;
        }
        const compState = typeof componentOwnershipState === "function"
            ? componentOwnershipState(item.id, ownedIds, upgradesByComp)
            : "none";
        if (compState === "obsolete") {
            return null;
        }

        const advice = itemMatchups(index, hero, activeEnemies, item, phaseIdx);
        let lowHits = 0;
        let belowHits = 0;
        for (const enemy of activeEnemies) {
            const outcome = effectiveOutcome(entry, enemy.id, phaseIdx);
            const level = outcome?.[0];
            if (level === "low" && !isPhaseOnlyLow(entry, enemy.id, phaseIdx, outcome)) {
                lowHits += 1;
            } else if (level === "below") {
                belowHits += 1;
            }
        }
        if (advice.rating !== COUNTER_RATING && lowHits > 0) {
            return null;
        }
        if (advice.rating !== COUNTER_RATING && belowHits > 0 && !advice.matches.length) {
            if (activeEnemies.length === 1 || belowHits >= 2 || (!entry.generallyGood && entry.rating !== "Common")) {
                return null;
            }
        }
        const weakFallback = entry.rating === "Rare" || entry.low;
        if (!advice.usual || (!advice.matches.length && weakFallback)) {
            return null;
        }

        const primary = advice.matches[0];
        const primaryWeight = primary ? (weights.get(primary.enemy.id) || 1) : 1;
        const strength = primary
            ? (primary.level === "good" ? 22 : 8) * primaryWeight +
                Math.min(primary.score, 75) * 0.25 + Math.min(advice.matches.length - 1, 3) * 3
            : 0;
        const penalty = lowHits * 8 + belowHits * 4 + (compState === "partial" ? 18 : 0);
        const timingWindow = index.snapshot.timing?.[hero.id]?.[item.id];
        const timing = _timingPenalty(entry, advice, minute, phaseIdx, timingWindow);

        const phaseNode = phaseIdx !== null && entry.phases?.[String(phaseIdx)];
        const buyRate = phaseNode ? phaseNode[0] : advice.usual.buy;
        const typicalMinute = _effectiveTypicalMinute(advice, timingWindow, minute);
        const earlyDamp = minute <= 3 && Number.isFinite(typicalMinute) && typicalMinute >= minute + 5 ? 0.35 : 1;
        const liftWeight = (phaseNode ? Math.min(1, (phaseNode[0] || 0) / MIN_PHASE_LIFT_RATE) : 0) * earlyDamp;
        const phaseLift = phaseNode ? Math.max(-8, Math.min(12, (phaseNode[1] - phaseNode[3]) * 0.2)) * liftWeight : 0;
        const ggWeight = (phaseNode ? Math.min(1, (phaseNode[0] || 0) / MIN_PHASE_GG_RATE) : 1) * earlyDamp;
        const buyBonus = Math.min(buyRate, 450) * 0.032 + Math.max(0, Math.min(buyRate, 900) - 450) * 0.022;
        const generalBonus = (entry.generallyGood ? 10 * ggWeight : 0) + buyBonus + phaseLift;

        const costInfo = typeof effectiveItemCost === "function"
            ? effectiveItemCost(item, ownedIds, index.itemMetadata)
            : { netCost: item.cost, hasOwnedComponent: false };
        const slotBonus = typeof slotCapacityBonus === "function"
            ? slotCapacityBonus(item, costInfo.hasOwnedComponent, context.slotsUsed)
            : 0;
        const affordBonus = typeof affordabilityBonus === "function"
            ? affordabilityBonus(costInfo.netCost, context.souls, minute, item.tier, costInfo.hasOwnedComponent)
            : 0;
        const synergyBonus = typeof buildSynergyBonus === "function"
            ? buildSynergyBonus(item, ownedIds, entries, index.itemMetadata)
            : 0;
        const comebackBonus = teamBehind && (item.slot === "isArmor" || advice.matches.length > 0) ? 3 : 0;
        const healthyFocus = primary &&
            (!Number.isFinite(primary.evidence?.baseline) || (primary.evidence?.win ?? 1000) >= primary.evidence.baseline - 15) &&
            (primary.level === "good" || !Number.isFinite(primary.evidence?.win) || !Number.isFinite(entry.usual?.win) ||
                primary.evidence.win >= entry.usual.win - 35) &&
            (primary.level === "good" || primary.score >= 10);
        const singleTargetBonus = activeEnemies.length === 1 && healthyFocus ? 8 : 0;

        const score = strength - penalty - timing + generalBonus + slotBonus + affordBonus + synergyBonus + comebackBonus + singleTargetBonus;
        return {
            advice: {
                ...advice,
                netCost: costInfo.netCost,
                hasOwnedComponent: costInfo.hasOwnedComponent,
            },
            score,
        };
    }).filter(Boolean);
    picks.sort((a, b) => b.score - a.score || a.advice.netCost - b.advice.netCost);
    return _selectUniqueShortlist(picks, index.itemMetadata);
}
