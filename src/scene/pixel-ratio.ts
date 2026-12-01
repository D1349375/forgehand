/**
 * The pixel ratio cap of the full-screen canvas (workbench-ui decision 14, requirement 83). The canvas fills the window, so it has
 * about 2.5 times the pixels of the old view; on the 2-core laptop the integrated GPU is shared with hand tracking. 1.5 is the
 * recommended cap; `?pixel-ratio=<0.5..2>` overrides it for the manual measurement and is read once at load, like `?hands-min-fps`.
 */
export const FULLSCREEN_MAX_PIXEL_RATIO = 1.5;

/** The smallest and largest value `?pixel-ratio` may ask for. */
export const PIXEL_RATIO_RANGE = { min: 0.5, max: 2 } as const;

/** The cap from the URL's query string: a number inside the range, or the default. */
export function pixelRatioCap(search: string): number {
  const raw = new URLSearchParams(search).get('pixel-ratio');
  if (raw === null || raw.trim() === '') return FULLSCREEN_MAX_PIXEL_RATIO;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < PIXEL_RATIO_RANGE.min || value > PIXEL_RATIO_RANGE.max) return FULLSCREEN_MAX_PIXEL_RATIO;
  return value;
}

/** The ratio the renderer uses: the screen's own ratio, but never above the cap. */
export function pixelRatioFor(devicePixelRatio: number, cap: number): number {
  const device = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(device, cap);
}
