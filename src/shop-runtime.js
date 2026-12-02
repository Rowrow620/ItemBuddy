const SHOP_POLL_SECONDS = 0.12;
const MATCH_REFRESH_TICKS = 4;

function guardShopTask(name, run, recover) {
    let failed = false;
    let recoveryFailed = false;
    return (...args) => {
        try {
            const result = run(...args);
            failed = recoveryFailed = false;
            return result;
        } catch (error) {
            if (!failed) {
                $.Msg("[ItemBuddy] " + name + ": " + error);
                failed = true;
            }
            // Cleanup can fail too if the game has already destroyed a panel.
            try {
                return recover?.();
            } catch (cleanupError) {
                if (!recoveryFailed) {
                    $.Msg("[ItemBuddy] " + name + " cleanup: " + cleanupError);
                    recoveryFailed = true;
                }
            }
        }
    };
}

function startShopPolling(root, container, { context, shortlist, hover, updateQuickBuy, movePanel }) {
    let tickCount = 0;
    let live;
    const clearHover = guardShopTask("clear hover", hover.clear);
    const cancelMove = guardShopTask("cancel drag", movePanel.cancel);
    const refreshMatch = guardShopTask("read match", () => {
        context.refreshCards();
        return context.readMatch();
    });
    const hideShortlist = () => container.AddClass("ItemBuddyShortlistUnavailable");
    const refreshShortlist = guardShopTask("render shortlist", match => {
        if (match) {
            shortlist.setMatch(match);
            container.RemoveClass("ItemBuddyShortlistUnavailable");
        } else {
            hideShortlist();
        }
    }, hideShortlist);
    const refreshHover = guardShopTask("render hover", () => {
        const blocked = typeof isShopContextSuppressed === "function" && isShopContextSuppressed(root);
        const hovered = !blocked && live && !movePanel.isUnlocked() ? context.readHovered(live.ownedIds) : null;
        if (hovered) {
            hover.render(hovered, live);
        } else {
            hover.clear();
        }
    }, clearHover);

    function suspend() {
        cancelMove();
        clearHover();
        tickCount = 0;
    }

    const update = guardShopTask("poll shop", () => {
        if (!root.visible || !root.BHasClass("gShopOpen")) {
            suspend();
            return;
        }
        if (updateQuickBuy()) {
            cancelMove();
        }
        if (tickCount % MATCH_REFRESH_TICKS === 0) {
            live = refreshMatch();
            refreshShortlist(live);
        }
        refreshHover();
        tickCount += 1;
    }, suspend);

    function tick() {
        if (!root.IsValid() || !container.IsValid()) {
            suspend();
            return;
        }
        update();
        $.Schedule(SHOP_POLL_SECONDS, tick);
    }

    tick();
}
