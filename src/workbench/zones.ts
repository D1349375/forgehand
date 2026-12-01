/**
 * The zones of the full-screen workbench and the free area they leave (workbench-ui requirements 3 and 8, design 5.1).
 * Pure: rectangles in client pixels go in, rectangles come out. `dom-zones.ts` reads the rectangles from the page.
 */

export interface Rect { left: number; top: number; right: number; bottom: number }

export interface ZoneRects {
  /** The whole stage: the window. */
  viewport: Rect;
  /** The HUD at the top, or null. */
  hud: Rect | null;
  /** The agent panel when it is expanded and sits in a column; null when collapsed (then it is one of `bottom`). */
  leftDock: Rect | null;
  /** The right dock while at least one panel is open (in the narrow layout the docks are one bottom sheet, listed in `bottom`). */
  rightDock: Rect | null;
  /** Everything along the bottom: the status bar, the collapsed agent bar, the tray, the narrow layout's sheet. */
  bottom: readonly Rect[];
}

/** A free area smaller than this in either direction is not a place to frame objects in; the whole stage is used instead. */
export const MIN_FREE_PX = 120;

export const rectWidth = (rect: Rect): number => rect.right - rect.left;
export const rectHeight = (rect: Rect): number => rect.bottom - rect.top;

/**
 * The part of the stage no zone covers (R3). Left: the left dock's right edge; right: the right dock's left edge;
 * top: the HUD's bottom; bottom: the smallest top of the bottom rectangles. Zones that are not there do not count.
 * When the zones leave less than `MIN_FREE_PX` in a direction, the stage's own edges are used in that direction.
 */
export function freeArea(zones: ZoneRects): Rect {
  const stage = zones.viewport;
  let left = zones.leftDock ? Math.max(stage.left, zones.leftDock.right) : stage.left;
  let right = zones.rightDock ? Math.min(stage.right, zones.rightDock.left) : stage.right;
  let top = zones.hud ? Math.max(stage.top, zones.hud.bottom) : stage.top;
  let bottom = zones.bottom.reduce((lowest, rect) => Math.min(lowest, rect.top), stage.bottom);
  if (right - left < MIN_FREE_PX) { left = stage.left; right = stage.right; }
  if (bottom - top < MIN_FREE_PX) { top = stage.top; bottom = stage.bottom; }
  return { left, top, right, bottom };
}

/**
 * The arguments for `camera.setViewOffset(W, H, x, y, W, H)` that move the canvas centre to the free area's centre (R8):
 * the scene point that projects to the canvas centre then projects to the free area's centre. `free` is in the canvas's
 * own pixels (left and top measured from the canvas's top left corner).
 */
export function viewOffsetFor(canvas: { width: number; height: number }, free: Rect): { x: number; y: number } {
  return {
    x: canvas.width / 2 - (free.left + free.right) / 2,
    y: canvas.height / 2 - (free.top + free.bottom) / 2,
  };
}

/** True when `free` is (nearly) the whole canvas, so no view offset is needed. */
export function coversCanvas(canvas: { width: number; height: number }, free: Rect): boolean {
  return free.left <= 0.5 && free.top <= 0.5 && free.right >= canvas.width - 0.5 && free.bottom >= canvas.height - 0.5;
}

/** A rectangle from a `DOMRect`-like box (left, top, width, height). */
export const rectOf = (box: { left: number; top: number; width: number; height: number }): Rect =>
  ({ left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height });

/**
 * The free area in the canvas's own pixels, clamped to the canvas, from a client-pixel rectangle and the canvas's client box.
 * Null when nothing of it is left.
 */
export function toCanvasArea(free: Rect, canvasBox: { left: number; top: number; width: number; height: number }): Rect | null {
  const area: Rect = {
    left: Math.max(0, free.left - canvasBox.left),
    top: Math.max(0, free.top - canvasBox.top),
    right: Math.min(canvasBox.width, free.right - canvasBox.left),
    bottom: Math.min(canvasBox.height, free.bottom - canvasBox.top),
  };
  return area.right > area.left && area.bottom > area.top ? area : null;
}
