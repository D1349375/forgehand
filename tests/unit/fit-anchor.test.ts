import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIT_FADE_MS, FIT_HOLD_MS, MAX_PREDICT_MS, SIDE_LOCK_RELEASE_MS } from '../../shared/fit-constants';
import { AnchorSmoother, axesOf, handsOfSide, orientationOf, poseHand, ScaleSmoother, SideLock, type WearSample } from '../../src/fit/anchor';
import { ArmTracker, type ArmSide } from '../../src/try-on/arm-pose';
import { seeded } from '../fixtures/fit-sequence';
import { syntheticHand } from '../fixtures/synthetic-hand';

/** An arm sample at time `t` with the wrist at `(x, y)` frame heights, at 800 mm per frame height (an 80 mm palm is 0.1). */
function sample(t: number, x = 0, y = 0, extra: Partial<WearSample> = {}): WearSample {
  return {
    side: 'left', sourceAspect: 1, wrist: new Vector3(x, y, 0), orientation: new Quaternion(), palmWidth: 0.1, forearmLength: 0.3, source: 'hand',
    seenAt: t + 40, capturedAt: t, validUntil: t + 1_000_000, mmPerUnit: 800, intervalMs: 100, ...extra,
  };
}

describe('the scale', () => {
  it('follows a slow change and restarts on a jump (R43)', () => {
    const scale = new ScaleSmoother();
    expect(scale.push(800, 0)).toBe(800);
    // A reading 10 % away is eased toward, not taken at once.
    const eased = scale.push(880, 100)!;
    expect(eased).toBeGreaterThan(800);
    expect(eased).toBeLessThan(840);
    // A reading 50 % away is a different hand distance: restart.
    expect(scale.push(1200, 200)).toBe(1200);
    expect(scale.push(null, 300)).toBe(1200);
  });

  it('reports the spread of the last seconds as a fraction', () => {
    const scale = new ScaleSmoother();
    const rng = seeded(3);
    for (let i = 0; i < 90; i++) scale.push(800 * (1 + 0.02 * rng.normal()), i * 111);
    const spread = scale.relativeSpread()!;
    expect(spread).toBeGreaterThan(0);
    // The average over about half a second keeps the spread under the 3 % of R75 for 2 % noise.
    expect(spread).toBeLessThan(0.03);
  });
});

describe('the worn side (R31, R45)', () => {
  it('keeps the first side and refuses the other arm', () => {
    const lock = new SideLock();
    expect(lock.accept('right', 0)).toBe(true);
    expect(lock.accept('left', 100)).toBe(false);
    expect(lock.accept('right', 200)).toBe(true);
    expect(lock.side).toBe('right');
  });

  it('gives the lock up only after the worn arm was missing for a long time', () => {
    const lock = new SideLock();
    lock.accept('right', 0);
    expect(lock.accept('left', SIDE_LOCK_RELEASE_MS - 1)).toBe(false);
    expect(lock.accept('left', SIDE_LOCK_RELEASE_MS + 1)).toBe(true);
    expect(lock.side).toBe('left');
  });

  it('never leaves a preferred side and drops the other hand before the tracker', () => {
    const lock = new SideLock('left');
    expect(lock.accept('right', 0)).toBe(false);
    expect(lock.accept('left', 10_000_000)).toBe(true);
    lock.setPreferred(null);
    expect(lock.accept('right', 10_000_001)).toBe(true);
    // Two hands in view: with a preferred side only that hand reaches the tracker.
    const right = syntheticHand({ cursor: { x: 0.3, y: 0.5 }, pinchM: 0.1, size: 0.3, side: 'right' });
    const left = syntheticHand({ cursor: { x: 0.7, y: 0.5 }, pinchM: 0.1, size: 0.3, side: 'left' });
    const frame = { width: 480, height: 480, hands: [right, left], body: [] };
    const sides: ArmSide[] = ['left', 'right'];
    for (const side of sides) {
      const only = handsOfSide(frame, side);
      expect(only.hands).toHaveLength(1);
      expect(only.hands[0]!.side).toBe(side);
      expect(new ArmTracker().update(only, 0)!.side).toBe(side);
    }
    // Without a preference the first hand wins.
    expect(new ArmTracker().update(frame, 0)!.side).toBe('right');
  });

  it('finds the hand that belongs to a pose', () => {
    const right = syntheticHand({ cursor: { x: 0.3, y: 0.5 }, pinchM: 0.1, size: 0.3, side: 'right' });
    const left = syntheticHand({ cursor: { x: 0.7, y: 0.5 }, pinchM: 0.1, size: 0.3, side: 'left' });
    const frame = { width: 480, height: 480, hands: [right, left], body: [] };
    const pose = new ArmTracker().update({ ...frame, hands: [left] }, 0)!;
    expect(poseHand(frame, pose)).toBe(left);
  });
});

describe('the anchor', () => {
  it('builds a rotation from a forearm direction and a normal, and reads the axes back', () => {
    const y = new Vector3(0.3, 0.9, 0.1);
    const z = new Vector3(0, 0.2, 1);
    const q = orientationOf(y, z)!;
    const axes = axesOf(q);
    expect(axes.y.angleTo(y.clone().normalize())).toBeLessThan(1e-6);
    // Orthogonal, right handed: x = y cross z.
    expect(axes.x.dot(axes.y)).toBeCloseTo(0, 6);
    expect(axes.z.dot(axes.y)).toBeCloseTo(0, 6);
    expect(new Vector3().crossVectors(axes.y, axes.z).angleTo(axes.x)).toBeLessThan(1e-6);
    expect(orientationOf(new Vector3(0, 0, 0), z)).toBeNull();
    expect(orientationOf(y, y)).toBeNull();
  });

  it('puts the wrist where the sample says, at the smoothed scale, and fades in', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(100, 0.1, -0.05));
    expect(anchor.update(100, true)!.opacity).toBe(0);
    const shown = anchor.update(100 + FIT_FADE_MS, true)!;
    expect(shown.opacity).toBe(1);
    expect(shown.position.x).toBeCloseTo(0.1, 6);
    expect(shown.position.y).toBeCloseTo(-0.05, 6);
    expect(shown.mmPerUnit).toBe(800);
    expect(shown.metric).toBe(true);
    expect(new AnchorSmoother().update(0, true)).toBeNull();
  });

  it('uses the knuckle width when no metric landmarks exist, and says so', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(0, 0, 0, { mmPerUnit: null }));
    const shown = anchor.update(500, true)!;
    // 80 mm assumed over a 0.1 frame-height palm.
    expect(shown.mmPerUnit).toBeCloseTo(800, 6);
    expect(shown.metric).toBe(false);
  });

  it('eases toward a velocity-predicted wrist between tracking results, and caps the prediction (ported from the cuff)', () => {
    const anchor = new AnchorSmoother();
    for (let i = 0; i < 12; i++) anchor.push(sample(i * 100, 0.01 * i));
    const last = 1100;
    const before = anchor.update(last + 1, true)!.position.x;
    let settled = before;
    for (let now = last + 16; now <= last + 160; now += 16) settled = anchor.update(now, true)!.position.x;
    // Moving to the right: by 160 ms it is predicted past the last result.
    expect(settled).toBeGreaterThan(before);
    // Prediction is capped at MAX_PREDICT_MS: later frames of the same result do not drift further.
    for (let now = last + 176; now <= last + MAX_PREDICT_MS + 600; now += 16) settled = anchor.update(now, true)!.position.x;
    const later = anchor.update(last + MAX_PREDICT_MS + 800, true)!.position.x;
    expect(Math.abs(later - settled)).toBeLessThan(1e-6);
    // A velocity of 0.0001 frame heights per millisecond predicts at most 0.0001 * MAX_PREDICT_MS beyond the filtered wrist.
    expect(later - 0.11).toBeLessThan(0.0001 * MAX_PREDICT_MS + 0.01);
  });

  it('holds a lost hand, fades it out, and removes it (ported from the cuff, R44)', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(100));
    expect(anchor.update(100 + FIT_FADE_MS, true)!.opacity).toBe(1);
    expect(anchor.update(500, true)!.opacity).toBe(1);
    anchor.update(510, false);
    expect(anchor.update(510 + FIT_HOLD_MS, false)!.opacity).toBe(1);
    expect(anchor.update(510 + FIT_HOLD_MS + FIT_FADE_MS / 2, false)!.opacity).toBeCloseTo(0.5);
    expect(anchor.update(510 + FIT_HOLD_MS + FIT_FADE_MS, false)).toBeNull();
    // The anchor stays gone until a new result arrives.
    expect(anchor.update(5000, false)).toBeNull();
  });

  it('holds for two tracking intervals when they are longer than the hold', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(0, 0, 0, { intervalMs: 800 }));
    anchor.update(FIT_FADE_MS, true);
    anchor.update(1000, false);
    expect(anchor.update(1000 + 1600, false)!.opacity).toBe(1);
    expect(anchor.update(1000 + 1600 + FIT_FADE_MS, false)).toBeNull();
  });

  it('never holds past the sample\'s own deadline', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(0, 0, 0, { validUntil: 300 }));
    anchor.update(FIT_FADE_MS, true);
    expect(anchor.update(300, true)!.opacity).toBe(1);
    expect(anchor.update(300 + FIT_FADE_MS, true)).toBeNull();
  });

  it('shows a returning hand where it is, fading in, with no jump from the old place', () => {
    const anchor = new AnchorSmoother();
    anchor.push(sample(0, -0.2, 0));
    anchor.update(FIT_FADE_MS, true);
    anchor.update(300, false);
    expect(anchor.update(300 + FIT_HOLD_MS + FIT_FADE_MS, false)).toBeNull();
    anchor.push(sample(2000, 0.3, 0.1));
    const first = anchor.update(2000, true)!;
    expect(first.position.x).toBeCloseTo(0.3, 6);
    expect(first.position.y).toBeCloseTo(0.1, 6);
    expect(first.opacity).toBe(0);
    expect(anchor.update(2000 + FIT_FADE_MS / 2, true)!.opacity).toBeCloseTo(0.5);
  });

  it('starts afresh when the side changes, with no velocity across the jump', () => {
    const anchor = new AnchorSmoother();
    for (let i = 0; i < 5; i++) anchor.push(sample(i * 100, 0.01 * i));
    anchor.push(sample(500, 0.5, 0.2, { side: 'right' }));
    const shown = anchor.update(500, true)!;
    expect(shown.position.x).toBeCloseTo(0.5, 6);
    expect(shown.side).toBe('right');
    // No velocity from the jump: a later frame of the same result stays on the new wrist.
    expect(anchor.update(500 + MAX_PREDICT_MS, true)!.position.x).toBeCloseTo(0.5, 3);
  });

  it('calms the jitter of a still wrist (R42, R75)', () => {
    const anchor = new AnchorSmoother();
    const rng = seeded(11);
    const noiseMm = 2;
    const raw: number[] = [];
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 90; i++) {
      const t = i * 111;
      const dx = noiseMm * rng.normal() / 800, dy = noiseMm * rng.normal() / 800;
      raw.push(Math.hypot(dx, dy) * 800);
      anchor.push(sample(t, 0.3 + dx, 0.1 + dy));
      const shown = anchor.update(t + 5, true)!;
      if (i >= 30) out.push({ x: shown.position.x * 800, y: shown.position.y * 800 });
    }
    const mean = { x: out.reduce((s, p) => s + p.x, 0) / out.length, y: out.reduce((s, p) => s + p.y, 0) / out.length };
    const rms = Math.sqrt(out.reduce((s, p) => s + (p.x - mean.x) ** 2 + (p.y - mean.y) ** 2, 0) / out.length);
    const rawRms = Math.sqrt(raw.reduce((s, v) => s + v * v, 0) / raw.length);
    expect(rawRms).toBeGreaterThan(2);
    expect(rms).toBeLessThan(rawRms * 0.7);
    expect(anchor.jitterMm(2000)).toBeLessThan(rawRms * 0.7);
  });

  it('smooths the forearm direction and the back-of-hand normal', () => {
    const anchor = new AnchorSmoother();
    const rng = seeded(5);
    const turned: number[] = [];
    for (let i = 0; i < 60; i++) {
      const wobble = 0.05 * rng.normal();
      const orientation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), wobble);
      anchor.push(sample(i * 111, 0, 0, { orientation }));
      const shown = anchor.update(i * 111 + 5, true)!;
      if (i >= 20) turned.push(new Quaternion().angleTo(shown.orientation) * 180 / Math.PI);
    }
    const rms = Math.sqrt(turned.reduce((s, v) => s + v * v, 0) / turned.length);
    // 0.05 rad of noise is about 2.9 degrees; the filter keeps well under that.
    expect(rms).toBeLessThan(2);
  });
});
