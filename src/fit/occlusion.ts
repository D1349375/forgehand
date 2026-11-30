import * as THREE from 'three';
import type { ArmProfile } from '../../shared/fit';
import { DEFAULT_BAND_OFFSET_MM, MASK_MAX_AGE_MS, PROXY_ELBOW_MM, PROXY_HAND_MM } from '../../shared/fit-constants';
import type { SegmentCrop, SegmentMask } from '../try-on/arm-pose';

/**
 * Occlusion by the real arm (body fit design 9, R58, R59). The arm's depth stand-in (an elliptic tube of the measured profile) is drawn
 * depth-only, and only where the latest wrist mask says skin or clothes. The far side of the worn object then fails the depth test
 * exactly where the real arm is. The mask stays in the page and on the GPU: it is packed into one two-channel texture and never read back.
 *
 * View units are the units of the wear view's camera: frame heights, x scaled by the source aspect, y up, origin at the frame centre.
 */

/** The latest wrist mask and what is needed to place it: the frame it was cut from and when that frame was captured. */
export interface MaskFeed {
  mask: SegmentMask;
  /** Size of the frame message the crop is expressed in, in pixels. */
  frame: { width: number; height: number };
  /** `performance.now()` when the frame was copied from the video. */
  capturedAt: number;
}

/** What the page measured from the camera picture for the look of the worn object; written by the fit session, read by the scene. */
export interface BodySensors {
  mask: MaskFeed | null;
  /** Mean luma (0..1) of the wrist crop, with the time it arrived. */
  luma: { value: number; at: number } | null;
}

export type OcclusionMode = 'mask' | 'proxy' | 'off';

/** How old a mask is at `now`, in milliseconds. */
export const maskAgeMs = (feed: Pick<MaskFeed, 'capturedAt'>, now: number): number => Math.max(0, now - feed.capturedAt);

/** A mask is used while it is at most `MASK_MAX_AGE_MS` old (R59). */
export const maskUsable = (feed: Pick<MaskFeed, 'capturedAt'> | null, now: number): boolean => feed !== null && maskAgeMs(feed, now) <= MASK_MAX_AGE_MS;

/**
 * How far the arm has moved on screen since the mask was captured, in view units: the anchor now (predicted) minus the anchor at the
 * capture time. Without an anchor at the capture time the mask is not moved.
 */
export function maskShift(now: { x: number; y: number }, atCapture: { x: number; y: number } | null): { x: number; y: number } {
  return atCapture ? { x: now.x - atCapture.x, y: now.y - atCapture.y } : { x: 0, y: 0 };
}

/**
 * The 3 x 3 matrix, row by row, from a view point `(u, v, 1)` to a mask texture coordinate (both in 0..1 inside the crop). The mask is
 * moved by `shift`: the point `(u, v)` looks up the mask where the arm was at `(u - shift.x, v - shift.y)`. Mask rows run from the crop's
 * top, so the texture coordinate is `mask pixel / size` with no flip (`src/fit/mask.ts` has the same mapping in pixel form).
 */
export function maskUvMatrix(crop: SegmentCrop, frame: { width: number; height: number }, shift: { x: number; y: number } = { x: 0, y: 0 }): number[] {
  const h = frame.height;
  const cos = Math.cos(crop.angleDeg * Math.PI / 180);
  const sin = Math.sin(crop.angleDeg * Math.PI / 180);
  // Frame pixel of view point (u, v): x = W/2 + H (u - sx), y = H/2 - H (v - sy); then the crop's centre is subtracted.
  const ox = frame.width / 2 - h * shift.x - crop.x;
  const oy = h / 2 + h * shift.y - crop.y;
  const k = 1 / crop.size;
  return [
    h * cos * k, -h * sin * k, (ox * cos + oy * sin) * k + 0.5,
    -h * sin * k, -h * cos * k, (-ox * sin + oy * cos) * k + 0.5,
    0, 0, 1,
  ];
}

/** The two planes of a mask interleaved for a two-channel texture: skin, then clothes. Reuses `into` when it has the right size. */
export function packMask(mask: Pick<SegmentMask, 'size' | 'skin' | 'clothes'>, into?: Uint8Array): Uint8Array {
  const count = mask.size * mask.size;
  const out = into && into.length === count * 2 ? into : new Uint8Array(count * 2);
  for (let i = 0; i < count; i++) {
    out[2 * i] = mask.skin[i]!;
    out[2 * i + 1] = mask.clothes[i]!;
  }
  return out;
}

export interface MaskUniforms {
  uMask: { value: THREE.Texture };
  uMaskUv: { value: THREE.Matrix3 };
  uUseMask: { value: number };
}

/** GLSL that every material gated by the mask shares: the uniforms and `armCover`, the mask's skin or clothes confidence at a view point. */
export const MASK_GLSL = /* glsl */ `
uniform sampler2D uMask;
uniform mat3 uMaskUv;
uniform float uUseMask;
// 1 where the mask says nothing (no mask, or a point outside the crop), else the larger of skin and clothes.
float armCover(vec2 view) {
  if (uUseMask < 0.5) return 1.0;
  vec3 m = uMaskUv * vec3(view, 1.0);
  if (m.x < 0.0 || m.x > 1.0 || m.y < 0.0 || m.y > 1.0) return 1.0;
  vec2 s = texture2D(uMask, m.xy).rg;
  return max(s.r, s.g);
}
`;

/** The texture of the latest mask and the uniforms that place it. One per wear view. */
export function createMaskLayer() {
  const uniforms: MaskUniforms = { uMask: { value: emptyTexture() }, uMaskUv: { value: new THREE.Matrix3() }, uUseMask: { value: 0 } };
  let feed: MaskFeed | null = null;
  let packed: Uint8Array | undefined;

  function setMask(next: MaskFeed): void {
    const size = next.mask.size;
    packed = packMask(next.mask, packed);
    let texture = uniforms.uMask.value as THREE.DataTexture;
    const image = texture.image as { width: number; height: number };
    if (image.width !== size || image.height !== size || texture.image.data !== packed) {
      texture.dispose();
      texture = new THREE.DataTexture(packed, size, size, THREE.RGFormat, THREE.UnsignedByteType);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.unpackAlignment = 1;
      uniforms.uMask.value = texture;
    }
    texture.needsUpdate = true;
    feed = next;
  }

  return {
    uniforms,
    get feed(): MaskFeed | null { return feed; },
    setMask,
    /** Chooses between the mask and the stand-in alone at `now`, and places the mask with `shift`. Returns which one is in use. */
    prepare(now: number, shift: { x: number; y: number }): 'mask' | 'proxy' {
      if (!feed || !maskUsable(feed, now)) {
        uniforms.uUseMask.value = 0;
        return 'proxy';
      }
      uniforms.uUseMask.value = 1;
      const m = maskUvMatrix(feed.mask.crop, feed.frame, shift);
      uniforms.uMaskUv.value.set(m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6]!, m[7]!, m[8]!);
      return 'mask';
    },
    /** Forgets the mask (a new worn session) without freeing the texture. */
    clear(): void {
      feed = null;
      uniforms.uUseMask.value = 0;
    },
    dispose(): void {
      uniforms.uMask.value.dispose();
      feed = null;
      packed = undefined;
    },
  };
}

export type MaskLayer = ReturnType<typeof createMaskLayer>;

function emptyTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat, THREE.UnsignedByteType);
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

const PROXY_VERTEX = /* glsl */ `
varying vec2 vView;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vView = world.xy;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PROXY_FRAGMENT = /* glsl */ `
${MASK_GLSL}
varying vec2 vView;
void main() {
  if (armCover(vView) < 0.5) discard;
  gl_FragColor = vec4(0.0);
}
`;

/**
 * The arm as a depth-only open tube along the body's Y axis: width along X, thickness along Z, in millimetres (body frame). It writes
 * depth and no colour, and discards the fragments where the mask shows neither skin nor clothes. It is drawn before the object.
 */
export function buildArmProxy(arm: ArmProfile, uniforms: MaskUniforms): THREE.Mesh {
  const rings = 24;
  const around = 28;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const s = -PROXY_HAND_MM + (PROXY_HAND_MM + PROXY_ELBOW_MM) * i / rings;
    const a = arm.widthAt(s) / 2;
    const b = arm.thicknessAt(s) / 2;
    const y = -(DEFAULT_BAND_OFFSET_MM + s);
    for (let j = 0; j < around; j++) {
      const phi = j / around * Math.PI * 2;
      positions.push(a * Math.sin(phi), y, b * Math.cos(phi));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const k = (j + 1) % around;
      const p = i * around + j, q = i * around + k, r = (i + 1) * around + j, t = (i + 1) * around + k;
      indices.push(p, r, q, q, r, t);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: PROXY_VERTEX,
    fragmentShader: PROXY_FRAGMENT,
    colorWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'arm-proxy';
  mesh.frustumCulled = false;
  // After the contact shadow, before everything that is drawn with a depth test, so the far side of the object fails it.
  mesh.renderOrder = -1;
  return mesh;
}
