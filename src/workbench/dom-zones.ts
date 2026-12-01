import { rectOf, type Rect, type ZoneRects } from './zones';

/**
 * Reads the zone rectangles of the page, one `getBoundingClientRect` per zone element, when asked (framing, a drop, a card
 * placement), never per frame (design 5.1). In the narrow layout the docks are one bottom sheet and the status bar sits under the HUD.
 */
export function zoneRectsFromDom(root: ParentNode = document): ZoneRects {
  const rect = (selector: string): Rect | null => {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 ? rectOf(box) : null;
  };
  const narrow = root.querySelector('.workbench')?.getAttribute('data-layout') === 'narrow';
  const viewport: Rect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const bottom: Rect[] = [];
  const add = (found: Rect | null) => { if (found) bottom.push(found); };
  let hud = rect('.hud');
  const status = rect('.status-bar');
  const tray = rect('.parts-tray');
  const leftExpanded = root.querySelector('.dock-left[data-expanded="true"]') !== null;
  const hasPanels = root.querySelector('.dock-right > :not([hidden])') !== null;
  add(tray);
  if (narrow) {
    // The status bar is under the HUD; the left and right docks are one sheet above the tray.
    if (status && hud) hud = { ...hud, bottom: Math.max(hud.bottom, status.bottom) };
    add(rect('.docks'));
    return { viewport, hud, leftDock: null, rightDock: null, bottom };
  }
  add(status);
  const left = rect('.dock-left');
  return {
    viewport,
    hud,
    leftDock: leftExpanded ? left : null,
    rightDock: hasPanels ? rect('.dock-right') : null,
    bottom: leftExpanded ? bottom : [...bottom, ...(left ? [left] : [])],
  };
}
