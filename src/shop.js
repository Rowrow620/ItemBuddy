function locateShopItem(root, index, item) {
    if (!root?.IsValid?.() || !item) {
        return;
    }
    const resolver = index.resolver;
    const cards = root.FindChildrenWithClassTraverse("mod_view") || [];
    const target = cards.find(card => {
        if (!card?.IsValid?.()) {
            return false;
        }
        const resolved = resolver
            ? resolver.resolveFromCard(card, shopCardName(card))
            : index.itemsByName.get(normalizeShopName(shopCardName(card)));
        return resolved?.id === item.id;
    });
    if (!target) {
        return;
    }
    target.ScrollParentToMakePanelFit?.(3, false);
    target.AddClass?.("IbShopPulse");
    $.Schedule(1.4, () => {
        if (target.IsValid?.()) {
            target.RemoveClass?.("IbShopPulse");
        }
    });
}

function mountItemBuddy(root, snapshot, debug) {
    const container = root.FindChildTraverse("ItemBuddy");
    if (!container || container.BHasClass("ItemBuddyReady")) {
        return;
    }

    const byId = id => container.FindChildTraverse(id);
    const index = createMatchupIndex(snapshot);
    const context = createShopContext(root, index, debug);
    let scene = root;
    for (let ancestor = scene.GetParent(); ancestor; ancestor = ancestor.GetParent()) {
        scene = ancestor;
    }
    const hover = createHoverView(root, scene, container, index, debug);
    const updateQuickBuy = createQuickBuyLayout(scene, container, byId("ItemBuddyControls"));
    const movePanel = bindShopPanelMove(container, byId("ItemBuddyPanel"), byId("ItemBuddyMoveHandle"),
        byId("ItemBuddyMoveButton"), byId("ItemBuddyMoveIcon"));
    const locateItem = guardShopTask("locate item", item => locateShopItem(root, index, item));
    const shortlist = createShortlistController(container, index, locateItem);
    const toggleButton = byId("ItemBuddyToggle");
    setShopTooltip(toggleButton, "ItemBuddy");
    toggleButton.SetPanelEvent("onactivate", () => container.ToggleClass("ItemBuddyOpen"));

    container.AddClass("ItemBuddyReady");
    startShopPolling(root, container, { context, shortlist, hover, updateQuickBuy, movePanel });
}

const shopRoot = $.GetContextPanel();
$.Schedule(0, guardShopTask("mount shop", () => {
    if (shopRoot?.IsValid()) {
        mountItemBuddy(shopRoot, snapshot, debugUI);
    }
}));
