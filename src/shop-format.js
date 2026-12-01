function setItemNameType(label, item) {
    for (const slot of ["isWeapon", "isArmor", "isTech"]) {
        label.SetHasClass(slot, item?.slot === slot);
    }
}

function formatItemBuddyEvidence(evidence) {
    const buy = (evidence.buy / 10).toFixed(1);
    const games = String(evidence.count).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return buy + "% bought · " + games + " games";
}

function formatHoverEvidence(evidence) {
    const purchases = formatItemBuddyEvidence(evidence);
    return Number.isFinite(evidence.win) ? (evidence.win / 10).toFixed(1) + "% wins · " + purchases : purchases;
}

function formatPurchaseTiming([first, last, lateStart, latePercent] = []) {
    if (first === undefined) {
        return "";
    }
    const window = first === last ? String(first) : first + "–" + last;
    const caption = "Most common at " + window + " min";
    return lateStart === undefined ? caption
        : caption + " · " + latePercent + "% bought at " + lateStart + " min or later";
}
