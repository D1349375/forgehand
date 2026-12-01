import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { coversCanvas, freeArea, MIN_FREE_PX, rectOf, toCanvasArea, viewOffsetFor, type Rect, type ZoneRects } from '../../src/workbench/zones';

const stage: Rect = { left: 0, top: 0, right: 1440, bottom: 1000 };
const zones = (patch: Partial<ZoneRects> = {}): ZoneRects => ({ viewport: stage, hud: null, leftDock: null, rightDock: null, bottom: [], ...patch });
const hud: Rect = { left: 0, top: 0, right: 1440, bottom: 96 };
const right: Rect = { left: 1060, top: 108, right: 1424, bottom: 850 };
const left: Rect = { left: 16, top: 108, right: 356, bottom: 850 };
const status: Rect = { left: 380, top: 820, right: 1040, bottom: 850 };
const tray: Rect = { left: 0, top: 864, right: 1440, bottom: 976 };

describe('freeArea', () => {
  it('is the whole stage when no zone is there', () => {
    expect(freeArea(zones())).toEqual(stage);
  });

  it('starts below the HUD', () => {
    expect(freeArea(zones({ hud }))).toEqual({ left: 0, top: 96, right: 1440, bottom: 1000 });
  });

  it('ends at the left edge of the right dock when a panel is open, and not otherwise', () => {
    expect(freeArea(zones({ hud, rightDock: right })).right).toBe(1060);
    expect(freeArea(zones({ hud, rightDock: null })).right).toBe(1440);
  });

  it('starts at the right edge of the left dock when the agent panel is a column', () => {
    expect(freeArea(zones({ hud, leftDock: left })).left).toBe(356);
    expect(freeArea(zones({ hud, leftDock: null })).left).toBe(0);
  });

  it('ends at the smallest top of the bottom rectangles', () => {
    expect(freeArea(zones({ hud, bottom: [status, tray] })).bottom).toBe(820);
    expect(freeArea(zones({ hud, bottom: [tray] })).bottom).toBe(864);
    expect(freeArea(zones({ hud, bottom: [] })).bottom).toBe(1000);
  });

  it('combines every zone', () => {
    expect(freeArea(zones({ hud, leftDock: left, rightDock: right, bottom: [status, tray] }))).toEqual({ left: 356, top: 96, right: 1060, bottom: 820 });
  });

  it('works in the narrow layout, where the docks are one bottom sheet in the bottom list', () => {
    const narrow: Rect = { left: 0, top: 0, right: 390, bottom: 844 };
    const sheet: Rect = { left: 0, top: 380, right: 390, bottom: 760 };
    const result = freeArea({ viewport: narrow, hud: { left: 0, top: 0, right: 390, bottom: 110 }, leftDock: null, rightDock: null, bottom: [sheet, { left: 0, top: 764, right: 390, bottom: 844 }] });
    expect(result).toEqual({ left: 0, top: 110, right: 390, bottom: 380 });
  });

  it('uses the stage when the zones leave almost nothing', () => {
    const squeezed = freeArea(zones({ hud, leftDock: { ...left, right: 700 }, rightDock: { ...right, left: 760 } }));
    expect(squeezed.left).toBe(0);
    expect(squeezed.right).toBe(1440);
    const low = freeArea(zones({ hud, bottom: [{ left: 0, top: 100, right: 1440, bottom: 900 }] }));
    expect(low.top).toBe(0);
    expect(low.bottom).toBe(1000);
    expect(MIN_FREE_PX).toBeGreaterThan(0);
  });

  it('never leaves the stage', () => {
    const area = freeArea(zones({ hud: { ...hud, bottom: -20 }, rightDock: { ...right, left: 2000 }, leftDock: { ...left, right: -5 } }));
    expect(area.left).toBeGreaterThanOrEqual(0);
    expect(area.right).toBeLessThanOrEqual(1440);
    expect(area.top).toBeGreaterThanOrEqual(0);
  });
});

describe('viewOffsetFor', () => {
  const canvas = { width: 1440, height: 1000 };

  it('is zero when the free area is centred on the canvas', () => {
    expect(viewOffsetFor(canvas, { left: 0, top: 0, right: 1440, bottom: 1000 })).toEqual({ x: 0, y: 0 });
    expect(viewOffsetFor(canvas, { left: 100, top: 50, right: 1340, bottom: 950 })).toEqual({ x: 0, y: 0 });
  });

  it('is positive when the free area lies left of or above the centre', () => {
    const offset = viewOffsetFor(canvas, { left: 0, top: 96, right: 1060, bottom: 820 });
    expect(offset.x).toBeCloseTo(720 - 530, 9);
    expect(offset.y).toBeCloseTo(500 - 458, 9);
  });

  it('projects the orbit target to the centre of the free area within 1 px (real PerspectiveCamera)', () => {
    const free: Rect = { left: 356, top: 96, right: 1060, bottom: 820 };
    const camera = new PerspectiveCamera(38, canvas.width / canvas.height, 0.01, 100);
    camera.position.set(3, 2, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const { x, y } = viewOffsetFor(canvas, free);
    camera.setViewOffset(canvas.width, canvas.height, x, y, canvas.width, canvas.height);
    const point = new Vector3(0, 0, 0).project(camera);
    const px = (point.x + 1) / 2 * canvas.width;
    const py = (1 - point.y) / 2 * canvas.height;
    expect(Math.abs(px - (free.left + free.right) / 2)).toBeLessThan(1);
    expect(Math.abs(py - (free.top + free.bottom) / 2)).toBeLessThan(1);
  });

  it('keeps the target at the free area centre for a non-square canvas and a free area at the right', () => {
    const wide = { width: 900, height: 500 };
    const free: Rect = { left: 300, top: 0, right: 900, bottom: 380 };
    const camera = new PerspectiveCamera(38, wide.width / wide.height, 0.01, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const { x, y } = viewOffsetFor(wide, free);
    camera.setViewOffset(wide.width, wide.height, x, y, wide.width, wide.height);
    const point = new Vector3(0, 0, 0).project(camera);
    expect(Math.abs((point.x + 1) / 2 * wide.width - 600)).toBeLessThan(1);
    expect(Math.abs((1 - point.y) / 2 * wide.height - 190)).toBeLessThan(1);
  });
});

describe('helpers', () => {
  it('coversCanvas is true only for the whole canvas', () => {
    const canvas = { width: 800, height: 600 };
    expect(coversCanvas(canvas, { left: 0, top: 0, right: 800, bottom: 600 })).toBe(true);
    expect(coversCanvas(canvas, { left: 0, top: 96, right: 800, bottom: 600 })).toBe(false);
    expect(coversCanvas(canvas, { left: 0, top: 0, right: 700, bottom: 600 })).toBe(false);
  });

  it('rectOf converts a box to edges', () => {
    expect(rectOf({ left: 10, top: 20, width: 30, height: 40 })).toEqual({ left: 10, top: 20, right: 40, bottom: 60 });
  });

  it('toCanvasArea moves a client rectangle into canvas pixels and clamps it', () => {
    const box = { left: 0, top: 0, width: 1440, height: 1000 };
    expect(toCanvasArea({ left: 356, top: 96, right: 1060, bottom: 820 }, box)).toEqual({ left: 356, top: 96, right: 1060, bottom: 820 });
    expect(toCanvasArea({ left: -50, top: -50, right: 2000, bottom: 2000 }, box)).toEqual({ left: 0, top: 0, right: 1440, bottom: 1000 });
    expect(toCanvasArea({ left: 110, top: 70, right: 300, bottom: 200 }, { left: 100, top: 50, width: 400, height: 300 })).toEqual({ left: 10, top: 20, right: 200, bottom: 150 });
    expect(toCanvasArea({ left: 2000, top: 0, right: 2100, bottom: 100 }, box)).toBeNull();
  });
});
