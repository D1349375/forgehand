import * as THREE from 'three';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { defaultArm } from '../../shared/fit';
import { MASK_MAX_AGE_MS, SEGMENT_SIZE } from '../../shared/fit-constants';
import { AnchorSmoother, type WearSample } from '../../src/fit/anchor';
import { frameToMask, sample as sampleMask } from '../../src/fit/mask';
import {
  buildArmProxy, createMaskLayer, maskAgeMs, maskShift, maskUsable, maskUvMatrix, packMask, type MaskFeed,
} from '../../src/fit/occlusion';
import { forearmMask, forearmSkinMask } from '../fixtures/fit-mask';
import { seeded } from '../fixtures/fit-sequence';

/** Occlusion by the real arm: the mask's place in the picture, its shift with the arm, its age and the depth stand-in (body fit Task 5, R58, R59). */

const FRAME = { width: 640, height: 480 };
const CROP = { x: 300, y: 260, size: 200, angleDeg: 25 };

/** The view point (frame heights, x scaled by the aspect, y up) of a frame pixel. */
const toView = (fx: number, fy: number) => ({ u: (fx - FRAME.width / 2) / FRAME.height, v: (FRAME.height / 2 - fy) / FRAME.height });
const apply = (m: readonly number[], u: number, v: number) => ({ x: m[0]! * u + m[1]! * v + m[2]!, y: m[3]! * u + m[4]! * v + m[5]! });

describe('the mask UV matrix', () => {
  it('sends every frame point to the same place as frameToMask of src/fit/mask.ts', () => {
    const rng = seeded(11);
    const m = maskUvMatrix(CROP, FRAME);
    for (let i = 0; i < 200; i++) {
      const fx = rng.next() * FRAME.width, fy = rng.next() * FRAME.height;
      const view = toView(fx, fy);
      const uv = apply(m, view.u, view.v);
      const expected = frameToMask(CROP, fx, fy, SEGMENT_SIZE);
      expect(uv.x).toBeCloseTo(expected.x / SEGMENT_SIZE, 9);
      expect(uv.y).toBeCloseTo(expected.y / SEGMENT_SIZE, 9);
    }
  });

  it('puts the crop centre at the middle of the texture and the last row of the matrix is 0 0 1', () => {
    const m = maskUvMatrix(CROP, FRAME);
    const view = toView(CROP.x, CROP.y);
    const centre = apply(m, view.u, view.v);
    expect(centre.x).toBeCloseTo(0.5, 9);
    expect(centre.y).toBeCloseTo(0.5, 9);
    expect(m.slice(6)).toEqual([0, 0, 1]);
  });

  it('moves the mask with the shift: a point looks up where the arm was before it moved', () => {
    const shift = { x: 0.07, y: -0.03 };
    const still = maskUvMatrix(CROP, FRAME);
    const moved = maskUvMatrix(CROP, FRAME, shift);
    const rng = seeded(5);
    for (let i = 0; i < 50; i++) {
      const u = rng.next() - 0.5, v = rng.next() - 0.5;
      const a = apply(moved, u + shift.x, v + shift.y);
      const b = apply(still, u, v);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
    }
  });

  it('finds the arm of a synthetic forearm mask at the arm, and the shifted mask at the arm after it moved', () => {
    // A vertical forearm 60 px wide through the frame point (300, 260), mask cut with an upright crop.
    const crop = { x: 300, y: 260, size: 200, angleDeg: 0 };
    const mask = forearmSkinMask({ crop, point: { x: 300, y: 260 }, axisDeg: 90, widthPx: 60 });
    const lookup = (fx: number, fy: number, shift = { x: 0, y: 0 }) => {
      const view = toView(fx, fy);
      const uv = apply(maskUvMatrix(crop, FRAME, shift), view.u, view.v);
      return sampleMask(mask.skin, mask.size, uv.x * mask.size, uv.y * mask.size);
    };
    expect(lookup(300, 300)).toBeGreaterThan(0.99);
    expect(lookup(300 + 45, 300)).toBeLessThan(0.01);
    // The arm moved 40 frame pixels to the right (in view units: 40 / height): the arm is now where the mask has background...
    expect(lookup(340, 300)).toBeLessThan(0.01 + 0.5);
    // ...and the shifted lookup finds the arm at the arm's new place and background at its old place.
    const shift = { x: 40 / FRAME.height, y: 0 };
    expect(lookup(340, 300, shift)).toBeGreaterThan(0.99);
    expect(lookup(300 - 40, 300, shift)).toBeLessThan(0.01);
  });
});

describe('the age and the shift of a mask', () => {
  const feed = (capturedAt: number) => ({ capturedAt });
  it('counts the age from the capture and uses a mask up to MASK_MAX_AGE_MS old (R59)', () => {
    expect(maskAgeMs(feed(1000), 1780)).toBe(780);
    expect(maskAgeMs(feed(1000), 900)).toBe(0);
    expect(maskUsable(feed(1000), 1000 + MASK_MAX_AGE_MS)).toBe(true);
    expect(maskUsable(feed(1000), 1000 + MASK_MAX_AGE_MS + 1)).toBe(false);
    expect(maskUsable(null, 0)).toBe(false);
  });

  it('is the anchor now minus the anchor at the capture, and nothing without the second', () => {
    expect(maskShift({ x: 0.3, y: 0.1 }, { x: 0.25, y: 0.12 })).toEqual({ x: expect.closeTo(0.05, 12), y: expect.closeTo(-0.02, 12) });
    expect(maskShift({ x: 0.3, y: 0.1 }, null)).toEqual({ x: 0, y: 0 });
  });
});

describe('the mask texture', () => {
  it('interleaves skin and clothes and reuses its buffer', () => {
    const planes = { size: 2, skin: Uint8Array.from([1, 2, 3, 4]), clothes: Uint8Array.from([10, 20, 30, 40]) };
    const packed = packMask(planes);
    expect(Array.from(packed)).toEqual([1, 10, 2, 20, 3, 30, 4, 40]);
    expect(packMask({ ...planes, skin: Uint8Array.from([9, 9, 9, 9]) }, packed)).toBe(packed);
    expect(packed[0]).toBe(9);
  });

  it('chooses the mask while it is fresh and the stand-in alone once it is older than 1.5 s, and sets the uniforms', () => {
    const layer = createMaskLayer();
    const mask = { ...forearmMask({ crop: { x: 100, y: 100, size: 100, angleDeg: 0 }, point: { x: 100, y: 100 }, axisDeg: 90, widthPx: 30 }), size: 256, crop: { x: 100, y: 100, size: 100, angleDeg: 0 }, ms: 1, timestamp: 0 };
    expect(layer.prepare(0, { x: 0, y: 0 })).toBe('proxy');
    expect(layer.uniforms.uUseMask.value).toBe(0);
    const feed: MaskFeed = { mask, frame: FRAME, capturedAt: 1000 };
    layer.setMask(feed);
    expect(layer.feed).toBe(feed);
    expect(layer.prepare(1700, { x: 0, y: 0 })).toBe('mask');
    expect(layer.uniforms.uUseMask.value).toBe(1);
    const texture = layer.uniforms.uMask.value as THREE.DataTexture;
    expect(texture.image.width).toBe(256);
    expect(texture.format).toBe(THREE.RGFormat);
    expect(layer.prepare(1000 + MASK_MAX_AGE_MS + 1, { x: 0, y: 0 })).toBe('proxy');
    expect(layer.uniforms.uUseMask.value).toBe(0);
    // A new mask of the same size updates the texture in place.
    const version = texture.version;
    layer.setMask({ ...feed, capturedAt: 3000 });
    expect(layer.uniforms.uMask.value).toBe(texture);
    expect(texture.version).toBeGreaterThan(version);
    expect(layer.prepare(3100, { x: 0, y: 0 })).toBe('mask');
    layer.clear();
    expect(layer.prepare(3100, { x: 0, y: 0 })).toBe('proxy');
    layer.dispose();
  });
});

describe('the depth stand-in of the arm', () => {
  it('writes depth and no colour, discards by the mask, and is drawn before the object', () => {
    const layer = createMaskLayer();
    const proxy = buildArmProxy(defaultArm(), layer.uniforms);
    const material = proxy.material as THREE.ShaderMaterial;
    expect(material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(material.colorWrite).toBe(false);
    expect(material.depthWrite).toBe(true);
    expect(material.uniforms.uMask).toBe(layer.uniforms.uMask);
    expect(material.fragmentShader).toContain('discard');
    expect(proxy.renderOrder).toBeLessThan(0);
    // 24 rings of 28 points around the body Y axis, from 30 mm toward the hand to 140 mm toward the elbow of the band centre.
    const position = proxy.geometry.getAttribute('position');
    expect(position.count).toBe(25 * 28);
    const ys = Array.from({ length: position.count }, (_, i) => position.getY(i));
    expect(Math.max(...ys)).toBeCloseTo(-(20 - 30), 6);
    expect(Math.min(...ys)).toBeCloseTo(-(20 + 140), 6);
    proxy.geometry.dispose();
    material.dispose();
    layer.dispose();
  });
});

describe('the anchor at the capture time of a mask', () => {
  /** A wrist moving right at 0.1 frame heights per second: 800 mm per frame height, so 80 mm per second. */
  function moving(): AnchorSmoother {
    const smoother = new AnchorSmoother();
    for (let i = 0; i <= 20; i++) {
      const t = i * 100;
      const s: WearSample = {
        side: 'left', sourceAspect: 1, wrist: new Vector3(0.1 * t / 1000, 0, 0), orientation: new Quaternion(), palmWidth: 0.1, forearmLength: 0.3, source: 'hand',
        seenAt: t + 40, capturedAt: t, validUntil: 1e9, mmPerUnit: 800, intervalMs: 100,
      };
      smoother.push(s);
    }
    return smoother;
  }

  it('is null before any result, and clamps outside the recorded times', () => {
    expect(new AnchorSmoother().positionAt(0)).toBeNull();
    const smoother = moving();
    expect(smoother.positionAt(-500)).toEqual(smoother.positionAt(0));
    expect(smoother.positionAt(99_999)).toEqual(smoother.positionAt(2000));
  });

  it('interpolates between results, so a mask captured between two frames gets a place between them', () => {
    const smoother = moving();
    const a = smoother.positionAt(1000)!, b = smoother.positionAt(1100)!, mid = smoother.positionAt(1050)!;
    expect(mid.x).toBeGreaterThan(Math.min(a.x, b.x) - 1e-12);
    expect(mid.x).toBeLessThan(Math.max(a.x, b.x) + 1e-12);
    expect(mid.x).toBeCloseTo((a.x + b.x) / 2, 9);
  });

  it('gives a shift that points the way the arm moved and grows with the age of the mask', () => {
    const smoother = moving();
    const now = smoother.update(2100, true)!;
    const young = maskShift(now.position, smoother.positionAt(1900));
    const old = maskShift(now.position, smoother.positionAt(1300));
    expect(young.x).toBeGreaterThan(0);
    expect(old.x).toBeGreaterThan(young.x * 2);
    // About 0.1 per second of age: a 0.8 s old mask has moved about 0.08 frame heights, less the lag of the filter.
    expect(old.x).toBeGreaterThan(0.05);
    expect(old.x).toBeLessThan(0.12);
    expect(Math.abs(old.y)).toBeLessThan(1e-9);
  });
});

describe('a synthetic forearm mask', () => {
  it('has skin on the arm, clothes under a sleeve, and nothing outside', () => {
    const crop = { x: 128, y: 128, size: 256, angleDeg: 0 };
    const { skin, clothes } = forearmMask({ crop, point: { x: 128, y: 128 }, axisDeg: 90, widthPx: 80, sleeve: { fromPx: 40, extraPx: 10 } });
    expect(sampleMask(skin, 256, 128, 100)).toBeGreaterThan(0.99);
    expect(sampleMask(clothes, 256, 128, 40)).toBeGreaterThan(0.99);
    expect(sampleMask(skin, 256, 20, 100)).toBeLessThan(0.01);
  });
});
