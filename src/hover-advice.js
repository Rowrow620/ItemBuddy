function itemHoverAdvice(index, hero, enemies, item) {
    const entry = hero && item && index.snapshot.buyers[hero.id]?.[item.id];
    const counters = [];
    const good = [];
    const low = [];
    const situational = [];

    for (const enemy of enemies) {
        const outcome = entry?.outcomes?.[enemy.id];
        let evidence = entry?.against?.[enemy.id];
        if (outcome) {
            const [, win, buy, count] = outcome;
            evidence = { win, buy, count };
        }
        const matchup = { enemy, evidence };
        if (item?.counters?.has(enemy.id)) {
            counters.push(matchup);
        } else if (outcome?.[0] === "good") {
            good.push(matchup);
        } else if (outcome?.[0] === "low") {
            low.push(matchup);
        } else if (evidence?.score > 0) {
            situational.push(matchup);
        }
    }

    if (counters.length) {
        return hoverResult("Counter", counters, entry?.usual,
            good.length ? hoverResult("Good", good, entry?.usual) : null);
    }
    if (good.length) {
        return hoverResult("Good", good, entry?.usual);
    }
    if (low.length) {
        return hoverResult("Low pick / low win", low, entry?.usual);
    }
    const general = generalItemRating(entry);
    if (general && general !== "Situational") {
        return hoverResult(general, [], entry.usual);
    }
    if (situational.length) {
        return hoverResult("Situational", situational, entry.usual);
    }
    return hoverResult(general, [], entry?.usual);
}

function hoverResult(level, matchups, usual, extra = null) {
    const best = matchups.reduce((largest, hit) =>
        hit.evidence && (!largest || hit.evidence.count > largest.evidence.count) ? hit : largest, null);
    return {
        level,
        opponents: matchups.map(hit => hit.enemy),
        evidence: best?.evidence || extra?.evidence || usual,
        statsOpponent: best?.enemy || extra?.statsOpponent,
        extra,
    };
}

function hoverRatingColor(level) {
    if (level === "Good" || level === "Counter" || level === "Generally good") {
        return "#a2c5af";
    }
    if (level === "Low pick / low win") {
        return "#e79d91";
    }
    return "#c1c2c9";
}
