function bindShopPanelMove(container, panel, handle, button, icon) {
    let unlocked = false;
    let drag = null;
    let lastPosition = "";

    function followPointer() {
        const pointer = $.MousePosition();
        const viewport = panoramaRect(container);
        const box = panoramaRect(panel);
        if (!Number.isFinite(pointer?.x) || !Number.isFinite(pointer?.y) || !viewport || !box) {
            return;
        }
        const target = clampPanelPosition(viewport, box, pointer.x - drag.x, pointer.y - drag.y);
        const position = panoramaPosition(viewport, target, panoramaScale(container));
        if (position !== lastPosition) {
            lastPosition = position;
            panel.style.position = position;
        }
    }

    function finishDrag() {
        const ghost = drag?.ghost;
        drag = null;
        if (ghost?.IsValid()) {
            ghost.DeleteAsync(0);
        }
    }

    const hideTooltip = () => $.DispatchEvent("CitadelUIHideTextTooltip", button);
    button.SetPanelEvent("onmouseover", () => {
        $.DispatchEvent("CitadelUIShowTextTooltip", button, unlocked ? "Lock panel" : "Unlock panel");
    });
    button.SetPanelEvent("onmouseout", hideTooltip);
    button.SetPanelEvent("onactivate", () => {
        unlocked = !unlocked;
        hideTooltip();
        icon.SetImage(unlocked ? "s2r://panorama/images/control_icons/lock_unlocked_psd.vtex"
            : "s2r://panorama/images/control_icons/lock_psd.vtex");
        handle.SetDraggable(unlocked);
        if (unlocked) {
            container.AddClass("ItemBuddyOpen");
        } else {
            finishDrag();
        }
    });

    $.RegisterEventHandler("DragStart", handle, guardShopTask("start drag", (_, settings) => {
        if (!unlocked) {
            return false;
        }
        const pointer = $.MousePosition();
        const box = panoramaRect(panel);
        if (!Number.isFinite(pointer?.x) || !Number.isFinite(pointer?.y) || !box) {
            return false;
        }
        // The real panel follows the cursor. A transparent display panel
        // leaves native drag capture and end events in charge of the gesture.
        const ghost = $.CreatePanel("Panel", container, "", {
            style: "width: 1px; height: 1px; opacity: 0;", hittest: "false",
        });
        const current = { x: pointer.x - box.x, y: pointer.y - box.y, ghost };
        drag = current;
        settings.displayPanel = ghost;
        settings.offsetX = 0;
        settings.offsetY = 0;
        settings.removePositionBeforeDrop = false;
        const move = guardShopTask("move panel", () => {
            if (drag !== current) {
                return;
            }
            if (!container.IsValid() || !panel.IsValid()) {
                finishDrag();
                return;
            }
            followPointer();
            $.Schedule(0.016, move);
        }, finishDrag);
        move();
        return drag === current;
    }, () => {
        finishDrag();
        return false;
    }));

    $.RegisterEventHandler("DragEnd", handle, guardShopTask("finish drag", () => {
        try {
            if (drag && panel.IsValid() && container.IsValid()) {
                followPointer();
            }
        } finally {
            finishDrag();
        }
        return true;
    }, () => true));

    handle.SetPanelEvent("ondblclick", () => {
        if (unlocked && panel.IsValid()) {
            finishDrag();
            lastPosition = "";
            panel.style.position = null;
        }
    });

    return {
        cancel: finishDrag,
        isUnlocked: () => unlocked,
    };
}
