function createQuickBuyReader(scene) {
    let quickBuyHud;
    let quickBuy;
    return function readQuickBuy() {
        if (!quickBuyHud?.IsValid()) {
            quickBuyHud = scene.FindChildTraverse("CitadelHudQuickbuy");
        }
        if (!quickBuy?.IsValid()) {
            quickBuy = scene.FindChildTraverse("QuickbuyShopSummary");
        }
        return {
            queueOpen: Boolean(quickBuyHud?.BHasClass("gQuickbuyShopShowQueue")),
            anchor: quickBuy?.visible !== false ? panoramaRect(quickBuy) : null,
        };
    };
}

function createQuickBuyLayout(scene, container, controls) {
    const readQuickBuy = createQuickBuyReader(scene);
    let previous = null;
    let queueVisible;

    function setQueueVisible(open) {
        if (open !== queueVisible) {
            container.SetHasClass("ItemBuddyQuickBuyOpen", open);
            queueVisible = open;
        }
    }

    function resetPosition() {
        if (previous !== null) {
            controls.style.position = null;
            previous = null;
        }
    }

    return guardShopTask("Quick Buy", () => {
        const { queueOpen, anchor } = readQuickBuy();
        // Keep the user's open/closed choice while the native queue covers this area.
        setQueueVisible(queueOpen);

        const viewport = panoramaRect(container);
        const box = panoramaRect(controls);
        if (!anchor || !viewport || !box) {
            if (!anchor) {
                resetPosition();
            }
            return queueOpen;
        }
        const scale = panoramaScale(container);
        // Only the summary anchors the pill. Queue and recommendation bounds can change independently.
        const left = anchor.x + anchor.width + 10 * scale.x;
        const top = anchor.y + (anchor.height - box.height) / 2;
        const target = clampPanelPosition(viewport, box, left, top);
        const position = panoramaPosition(viewport, target, scale);
        if (position !== previous) {
            controls.style.position = position;
            previous = position;
        }
        return queueOpen;
    }, () => {
        // Leave room for the native queue when its visibility cannot be read.
        setQueueVisible(true);
        resetPosition();
        return true;
    });
}
