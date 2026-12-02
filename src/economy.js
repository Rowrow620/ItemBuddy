function phaseForMinute(minute) {
    if (!Number.isFinite(minute)) {
        return null;
    }
    if (minute < 9) {
        return 0;
    }
    if (minute < 20) {
        return 1;
    }
    if (minute < 30) {
        return 2;
    }
    return 3;
}

function effectiveItemCost(item, ownedIds, itemMetadata) {
    if (!item?.cost) {
        return { netCost: 0, hasOwnedComponent: false };
    }
    const components = item.components;
    if (!components?.length || !ownedIds?.size) {
        return { netCost: item.cost, hasOwnedComponent: false };
    }
    let discount = 0;
    let hasOwnedComponent = false;
    const seen = new Set();
    const stack = [...components];
    while (stack.length) {
        const compId = stack.pop();
        if (seen.has(compId)) {
            continue;
        }
        seen.add(compId);
        const comp = itemMetadata?.get(compId);
        if (!comp) {
            continue;
        }
        if (ownedIds.has(compId)) {
            discount += comp.cost || 0;
            hasOwnedComponent = true;
        } else if (comp.components?.length) {
            for (const nested of comp.components) {
                stack.push(nested);
            }
        }
    }
    return {
        netCost: Math.max(0, item.cost - discount),
        hasOwnedComponent,
    };
}

function buildUpgradeGraph(itemMetadata) {
    const upgradesByComp = new Map();
    if (!itemMetadata) {
        return upgradesByComp;
    }
    for (const [id, item] of itemMetadata.entries()) {
        for (const compId of item.components || []) {
            if (!upgradesByComp.has(compId)) {
                upgradesByComp.set(compId, []);
            }
            upgradesByComp.get(compId).push(id);
        }
    }
    return upgradesByComp;
}

function _isFullyUpgradedOrOwned(itemId, ownedIds, upgradesByComp, visited = new Set()) {
    if (ownedIds.has(itemId)) {
        return true;
    }
    if (visited.has(itemId)) {
        return false;
    }
    visited.add(itemId);
    const upgrades = upgradesByComp?.get(itemId);
    return Boolean(upgrades?.length && upgrades.every(upId => _isFullyUpgradedOrOwned(upId, ownedIds, upgradesByComp, visited)));
}

function _hasAnyOwnedUpgrade(itemId, ownedIds, upgradesByComp, visited = new Set()) {
    const upgrades = upgradesByComp?.get(itemId);
    if (!upgrades?.length || visited.has(itemId)) {
        return false;
    }
    visited.add(itemId);
    return upgrades.some(upId => ownedIds.has(upId) || _hasAnyOwnedUpgrade(upId, ownedIds, upgradesByComp, visited));
}

function componentOwnershipState(itemId, ownedIds, upgradesByComp) {
    if (!ownedIds?.size || !upgradesByComp?.get(itemId)?.length) {
        return "none";
    }
    if (_isFullyUpgradedOrOwned(itemId, ownedIds, upgradesByComp)) {
        return "obsolete";
    }
    return _hasAnyOwnedUpgrade(itemId, ownedIds, upgradesByComp) ? "partial" : "none";
}

function _isComponentAncestor(ancestorId, itemId, itemMetadata, visited = new Set()) {
    if (visited.has(itemId)) {
        return false;
    }
    visited.add(itemId);
    const comps = itemMetadata?.get(itemId)?.components;
    if (!comps?.length) {
        return false;
    }
    return comps.includes(ancestorId) || comps.some(cid => _isComponentAncestor(ancestorId, cid, itemMetadata, visited));
}

function itemsShareUpgradeLine(aId, bId, itemMetadata) {
    if (aId === bId) {
        return true;
    }
    return _isComponentAncestor(aId, bId, itemMetadata) || _isComponentAncestor(bId, aId, itemMetadata);
}

function slotCapacityBonus(item, hasOwnedComponent, slotsUsed, maxSlots = 12) {
    if (!Number.isFinite(slotsUsed)) {
        return 0;
    }
    if (slotsUsed >= maxSlots) {
        if (hasOwnedComponent) {
            return 14;
        }
        return item.tier <= 2 ? -35 : -26;
    }
    if (slotsUsed >= maxSlots - 2) {
        if (hasOwnedComponent) {
            return 8;
        }
        return item.tier === 1 ? -6 : 0;
    }
    return hasOwnedComponent ? 5 : 0;
}

function affordabilityBonus(netCost, souls, minute = null, itemTier = null, hasOwnedComponent = false) {
    if (!Number.isFinite(netCost)) {
        return 0;
    }
    if (Number.isFinite(souls)) {
        if (minute !== null && minute <= 1 && netCost > souls) {
            return -22;
        }
        if (netCost <= souls) {
            return minute !== null && minute <= 1 ? 8 : 6;
        }
        const deficit = netCost - souls;
        if (deficit <= 800) {
            return 2;
        }
        let penalty = -Math.min(14, (deficit - 800) / 300);
        if (!hasOwnedComponent && minute !== null && itemTier !== null) {
            if (minute < 10 && itemTier >= 3 && deficit > 800) {
                penalty -= Math.min(18, (deficit - 800) / 140);
            } else if (itemTier >= 4 && deficit > 1600) {
                // Ease off the penalty for expensive Tier-4 items gradually after 14 min instead of dropping it at 20 min.
                const fade = Math.max(0.25, 1 - Math.max(0, minute - 14) / 18);
                penalty -= Math.min(16, (deficit - 1200) / 140) * fade;
            }
        }
        return penalty;
    }
    if (minute === 0 && netCost > 800) {
        return -18;
    }
    return 0;
}

function buildSynergyBonus(item, ownedIds, entries, itemMetadata) {
    if (!ownedIds?.size || !entries) {
        return 0;
    }
    let transitionBest = 0;
    const slotCounts = { isWeapon: 0, isArmor: 0, isTech: 0 };
    for (const ownedId of ownedIds) {
        const meta = itemMetadata?.get(ownedId);
        if (meta?.slot && meta.tier >= 2) {
            slotCounts[meta.slot] = (slotCounts[meta.slot] || 0) + 1;
        }
        const edges = entries[ownedId]?.edges;
        if (edges?.length) {
            for (const [targetId, share] of edges) {
                if (targetId === item.id) {
                    transitionBest = Math.max(transitionBest, share);
                }
            }
        }
    }
    const transitionScore = Math.min(8, transitionBest * 0.025);
    const sameCategoryCount = item.slot ? (slotCounts[item.slot] || 0) : 0;
    const archetypeScore = sameCategoryCount >= 2 ? 2 : 0;
    return transitionScore + archetypeScore;
}
