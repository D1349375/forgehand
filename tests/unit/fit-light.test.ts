import { describe, expect, it } from 'vitest';
import { LIGHT_MAX, LIGHT_MID, LIGHT_MIN, LIGHT_TAU_MS } from '../../shared/fit-constants';
import { LightFollower, lightTarget } from '../../src/fit/light';

/** The light that follows the video's brightness (body fit Task 5, R61). */

describe('the light a luma asks for', () => {
  it('is luma over LIGHT_MID, kept between LIGHT_MIN and LIGHT_MAX', () => {
    expect(lightTarget(LIGHT_MID)).toBe(1);
    expect(lightTarget(0.2)).toBeCloseTo(0.2 / 0.45, 9);
    expect(lightTarget(0.2)).toBeCloseTo(0.44, 2);
    expect(lightTarget(0)).toBe(LIGHT_MIN);
    expect(lightTarget(0.05)).toBe(LIGHT_MIN);
    expect(lightTarget(0.9)).toBe(LIGHT_MAX);
    expect(lightTarget(1)).toBe(LIGHT_MAX);
    expect(lightTarget(Number.NaN)).toBe(1);
  });
});

describe('the smoothed light factor', () => {
  it('is 1 before any luma and takes the first luma at once', () => {
    const follower = new LightFollower();
    expect(follower.factor).toBe(1);
    expect(follower.update(null, 0)).toBe(1);
    expect(follower.update(0.9, 10)).toBe(LIGHT_MAX);
  });

  it('eases toward a new luma with the time constant LIGHT_TAU_MS', () => {
    const follower = new LightFollower();
    follower.update(0.45, 0);
    // After one time constant it has covered 1 - 1/e of the way from 1 to 0.444.
    follower.update(0.2, 0);
    const after = follower.update(0.2, LIGHT_TAU_MS);
    const target = 0.2 / 0.45;
    expect(after).toBeCloseTo(1 + (1 - Math.exp(-1)) * (target - 1), 6);
    // Two seconds later it is within 2 % of the target (R61, the e2e case reads 0.44 within 2 s).
    let value = after;
    for (let t = LIGHT_TAU_MS + 50; t <= 2000; t += 50) value = follower.update(0.2, t);
    expect(value).toBeLessThan(target + 0.02);
    expect(value).toBeGreaterThan(target);
  });

  it('does not depend on how often it is updated', () => {
    const coarse = new LightFollower();
    const fine = new LightFollower();
    coarse.update(0.45, 0);
    fine.update(0.45, 0);
    coarse.update(0.9, 0);
    fine.update(0.9, 0);
    coarse.update(0.2, 1000);
    for (let t = 10; t <= 1000; t += 10) fine.update(0.2, t);
    expect(fine.factor).toBeCloseTo(coarse.factor, 3);
  });

  it('keeps its factor while no luma arrives, and starts again after reset', () => {
    const follower = new LightFollower();
    follower.update(0.9, 0);
    expect(follower.update(null, 5000)).toBe(LIGHT_MAX);
    follower.reset();
    expect(follower.factor).toBe(1);
    expect(follower.update(0.2, 6000)).toBeCloseTo(0.44, 2);
  });
});
