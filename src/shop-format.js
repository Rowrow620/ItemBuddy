function setItemNameType(label, item) {
    for (const slot of ["isWeapon", "isArmor", "isTech"]) {
        label.SetHasClass(slot, item?.slot === slot);
    }
}

function formatSoulsCost(cost, hasOwnedComponent = false) {
    if (!Number.isFinite(cost)) {
        return "";
    }
    const formatted = String(cost).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return hasOwnedComponent ? "Upgrade · " + formatted : formatted;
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
