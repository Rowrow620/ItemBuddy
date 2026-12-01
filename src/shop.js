function mountItemBuddy(root, catalog, snapshot, debug) {
    const container = root.FindChildTraverse("ItemBuddy");
    if (!container || container.BHasClass("ItemBuddyReady")) {
        return;
    }

    const byId = id => container.FindChildTraverse(id);
    const index = createMatchupIndex(snapshot, catalog);
    const context = createShopContext(root, index, debug);
    let scene = root;
    for (let ancestor = scene.GetParent(); ancestor; ancestor = ancestor.GetParent()) {
        scene = ancestor;
    }
    const hover = createHoverView(root, scene, container, index, debug);
    const updateQuickBuy = createQuickBuyLayout(scene, container, byId("ItemBuddyControls"));
    const movePanel = bindShopPanelMove(container, byId("ItemBuddyPanel"), byId("ItemBuddyMoveHandle"),
        byId("ItemBuddyMoveButton"), byId("ItemBuddyMoveIcon"));
    const shortlist = createShortlistController(container, index);
    const toggleButton = byId("ItemBuddyToggle");
    setShopTooltip(toggleButton, "ItemBuddy");
    toggleButton.SetPanelEvent("onactivate", () => container.ToggleClass("ItemBuddyOpen"));

    container.AddClass("ItemBuddyReady");
    startShopPolling(root, container, { context, shortlist, hover, updateQuickBuy, movePanel });
}

const shopRoot = $.GetContextPanel();
$.Schedule(0, guardShopTask("mount shop", () => {
    if (shopRoot?.IsValid()) {
        mountItemBuddy(shopRoot, catalog, snapshot, debugUI);
    }
}));
