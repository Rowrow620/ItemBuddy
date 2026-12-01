const HOVER_GAP = 24;

function intersectionArea(a, b) {
    const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
    const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    return width * height;
}

function placeHoverCard(viewport, anchor, size, stockTip) {
    const { width, height } = size;
    const centerX = anchor.x + (anchor.width - width) / 2;
    const centerY = anchor.y + (anchor.height - height) / 2;
    const below = anchor.y + anchor.height + HOVER_GAP;
    const above = anchor.y - height - HOVER_GAP;
    // The native tile can grow on hover. Reserve breathing room around its
    // layout box even when a screen-edge clamp changes the candidate.
    const itemSafeArea = {
        x: anchor.x - HOVER_GAP,
        y: anchor.y - HOVER_GAP,
        width: anchor.width + 2 * HOVER_GAP,
        height: anchor.height + 2 * HOVER_GAP,
    };
    const candidates = [
        [centerX, below],
        [centerX, above],
        [anchor.x + anchor.width + HOVER_GAP, centerY],
        [anchor.x - width - HOVER_GAP, centerY],
        [anchor.x, below],
        [anchor.x + anchor.width - width, below],
        [anchor.x, above],
        [anchor.x + anchor.width - width, above],
    ];
    if (stockTip) {
        // If the game occupies the nearest slot, also try just past its edge.
        candidates.push(
            [stockTip.x + stockTip.width + HOVER_GAP, below],
            [stockTip.x - width - HOVER_GAP, below],
            [centerX, stockTip.y + stockTip.height + HOVER_GAP],
            [centerX, stockTip.y - height - HOVER_GAP],
        );
    }
    let best = null;
    candidates.forEach(([x, y], order) => {
        const { x: left, y: top } = clampPanelPosition(viewport, size, x, y);
        const box = { x: left, y: top, width, height };
        const overlap = intersectionArea(box, itemSafeArea) + (stockTip ? intersectionArea(box, stockTip) : 0);
        const distance = Math.hypot(left - centerX, top - centerY) + order * 3;
        if (!best || overlap < best.overlap || (overlap === best.overlap && distance < best.distance)) {
            best = { box, overlap, distance };
        }
    });
    return best.box;
}

function createHoverPositioner(root, container, panel, debug) {
    let previous = "";
    let lastDebugItem = null;
    return function positionHover(card, name, tooltip) {
        const viewport = panoramaRect(container) || panoramaRect(root);
        const anchor = panoramaRect(card);
        if (!viewport || !anchor) {
            return false;
        }

        const scale = panoramaScale(container);
        const size = {
            width: panel.actuallayoutwidth || 292 * scale.x,
            height: panel.actuallayoutheight || 96 * scale.y,
        };
        const stockTip = panoramaRect(tooltip);
        const fitted = placeHoverCard(viewport, anchor, size, stockTip);
        const position = panoramaPosition(viewport, fitted, scale);
        if (position !== previous) {
            panel.style.position = position;
            previous = position;
        }
        if (debug && lastDebugItem !== name) {
            $.Msg("[ItemBuddy placement] " + JSON.stringify({ name, viewport, anchor, stockTip, position }));
            lastDebugItem = name;
        }
        return true;
    };
}
