const VIEWPORT_GUTTER = 8;

function clampPanelPosition(viewport, size, x, y) {
    const left = viewport.x + VIEWPORT_GUTTER;
    const top = viewport.y + VIEWPORT_GUTTER;
    return {
        x: Math.max(left, Math.min(x, viewport.x + viewport.width - size.width - VIEWPORT_GUTTER)),
        y: Math.max(top, Math.min(y, viewport.y + viewport.height - size.height - VIEWPORT_GUTTER)),
    };
}

function panoramaRect(panel) {
    if (!panel?.IsValid()) {
        return null;
    }
    const width = panel.actuallayoutwidth;
    const height = panel.actuallayoutheight;
    if (!(width > 0 && height > 0)) {
        return null;
    }
    const point = panel.GetPositionWithinWindow?.();
    let x = point?.x ?? point?.[0];
    let y = point?.y ?? point?.[1];
    // The fallback uses layout offsets from each ancestor when the binding omits a window position.
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
        x = 0;
        y = 0;
        for (let parent = panel; parent; parent = parent.GetParent()) {
            x += parent.actualxoffset || 0;
            y += parent.actualyoffset || 0;
            if (parent !== panel) {
                x -= parent.scrolloffset_x || 0;
                y -= parent.scrolloffset_y || 0;
            }
        }
    }
    return { x, y, width, height };
}

function panoramaScale(panel) {
    return { x: panel.actualuiscale_x || 1, y: panel.actualuiscale_y || 1 };
}

function panoramaPosition(viewport, point, scale) {
    const x = Math.round((point.x - viewport.x) / scale.x);
    const y = Math.round((point.y - viewport.y) / scale.y);
    return x + "px " + y + "px 0px";
}
