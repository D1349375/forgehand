import { describe, expect, it } from 'vitest';
import { FULLSCREEN_MAX_PIXEL_RATIO, pixelRatioCap, pixelRatioFor } from '../../src/scene/pixel-ratio';

describe('pixel ratio of the full-screen canvas (workbench-ui decision 14)', () => {
  it('caps at 1.5 by default', () => {
    expect(FULLSCREEN_MAX_PIXEL_RATIO).toBe(1.5);
    expect(pixelRatioCap('')).toBe(1.5);
    expect(pixelRatioCap('?hands=debug')).toBe(1.5);
  });

  it('reads ?pixel-ratio inside 0.5 to 2 and ignores everything else', () => {
    expect(pixelRatioCap('?pixel-ratio=1')).toBe(1);
    expect(pixelRatioCap('?pixel-ratio=2')).toBe(2);
    expect(pixelRatioCap('?pixel-ratio=0.5')).toBe(0.5);
    expect(pixelRatioCap('?a=1&pixel-ratio=1.25')).toBe(1.25);
    for (const bad of ['?pixel-ratio=0.1', '?pixel-ratio=3', '?pixel-ratio=abc', '?pixel-ratio=', '?pixel-ratio=NaN']) expect(pixelRatioCap(bad)).toBe(1.5);
  });

  it('uses the screen ratio up to the cap', () => {
    expect(pixelRatioFor(1, 1.5)).toBe(1);
    expect(pixelRatioFor(1.25, 1.5)).toBe(1.25);
    expect(pixelRatioFor(2, 1.5)).toBe(1.5);
    expect(pixelRatioFor(3, 2)).toBe(2);
    expect(pixelRatioFor(0, 1.5)).toBe(1);
    expect(pixelRatioFor(Number.NaN, 1.5)).toBe(1);
  });
});
