const UNDERPERFORMS_RATING = "Underperforms";

function _hitStrength(hit, isNegative) {
    const ev = hit.evidence;
    if (!ev) {
        return -Infinity;
    }
    if (isNegative && Number.isFinite(ev.win) && Number.isFinite(ev.baseline)) {
        return ev.baseline - ev.win;
    }
    if (Number.isFinite(ev.score) && ev.score > 0) {
        return ev.score + (Number.isFinite(ev.win) && Number.isFinite(ev.baseline) ? (ev.win - ev.baseline) * 0.5 : 0);
    }
    if (Number.isFinite(ev.win) && Number.isFinite(ev.baseline)) {
        return ev.win - ev.baseline;
    }
    return ev.win ?? 0;
}

function _enemyMeasured(entry, enemyId, evidence) {
    if (Number.isFinite(evidence?.win)) {
        return true;
    }
    if (!entry) {
        return false;
    }
    if (Array.isArray(entry.measured)) {
        return entry.measured.includes(enemyId);
    }
    if (Array.isArray(entry.sparse)) {
        return !entry.sparse.includes(enemyId);
    }
    return false;
}

function itemHoverAdvice(index, hero, enemies, item, phaseIdx = null, variant = null) {
    const entry = hero && item && index.snapshot.buyers[hero.id]?.[item.id];
    const good = [];
    const low = [];
    const below = [];
    const situational = [];
    let hasMatchupData = false;

    const general = generalItemRating(entry);
    const strongGeneral = general === "Generally good" || general === "Common";

    for (const enemy of enemies) {
        const outcome = effectiveOutcome(entry, enemy.id, phaseIdx);
        const evidence = matchupEvidence(entry?.against?.[enemy.id], outcome);
        const matchup = { enemy, evidence };
        hasMatchupData = hasMatchupData || _enemyMeasured(entry, enemy.id, evidence);
        const isGood = typeof eligibleCounterOutcome === "function"
            ? eligibleCounterOutcome(entry, outcome)
            : outcome?.[0] === "good";
        if (isGood) {
            good.push(matchup);
        } else if (outcome?.[0] === "low" && (typeof isPhaseOnlyLow !== "function" || !isPhaseOnlyLow(entry, enemy.id, phaseIdx, outcome))) {
            low.push(matchup);
        } else if (outcome?.[0] === "below") {
            below.push(matchup);
        } else if (evidence?.score > 0) {
            situational.push(matchup);
        }
    }

    const withVariant = result => {
        if (!variant?.isCorrupted || !result.level) {
            return result;
        }
        return { ...result, suffix: "Corrupted" };
    };

    if (good.length) {
        return withVariant(hoverResult(COUNTER_RATING, good, false));
    }
    if (low.length && !strongGeneral) {
        return withVariant(hoverResult("Low pick / low win", low, true));
    }
    if (situational.length) {
        return withVariant(hoverResult(strongGeneral ? general : "Situational", situational, false));
    }
    const heroSampled = Boolean(hero && (index.snapshot.heroMatches?.[hero.id] || 0) >= MIN_SAMPLED_HERO_MATCHES);
    if (below.length && !strongGeneral) {
        return withVariant(hoverResult(UNDERPERFORMS_RATING, below, true));
    }
    if (general === RARELY_BOUGHT_RATING || general === "Rare") {
        return withVariant(hoverResult(general, [], false));
    }
    if (!entry && hero && item && heroSampled) {
        return withVariant(hoverResult(RARELY_BOUGHT_RATING, [], false));
    }
    if (hero && item && enemies.length && !hasMatchupData && !general) {
        return withVariant(hoverResult(LIMITED_RATING, []));
    }
    if (general && general !== "Situational") {
        return withVariant(hoverResult(general, [], false));
    }
    if (hero && item && enemies.length && !hasMatchupData && !heroSampled) {
        return withVariant(hoverResult(LIMITED_RATING, []));
    }
    return withVariant(hoverResult(general || (hero && item ? LIMITED_RATING : ""), [], false));
}

function hoverResult(level, matchups, isNegative = false) {
    const ordered = matchups.slice().sort((a, b) =>
        (_hitStrength(b, isNegative) - _hitStrength(a, isNegative)) ||
        ((b.evidence?.count || 0) - (a.evidence?.count || 0))
    );
    return {
        level,
        opponents: ordered.map(hit => hit.enemy),
    };
}

function hoverRatingColor(level) {
    if (level === COUNTER_RATING || level === "Generally good") {
        return "#a2c5af";
    }
    if (level === "Low pick / low win" || level === UNDERPERFORMS_RATING) {
        return "#e79d91";
    }
    if (level === RARELY_BOUGHT_RATING) {
        return "#cfa882";
    }
    return "#c1c2c9";
}
