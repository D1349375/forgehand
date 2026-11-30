import * as THREE from 'three';
import type { AngleFit } from '../../shared/fit';
import { SHADOW_GAP_MM, SHADOW_MAX, SHADOW_OUTER_ROWS, SHADOW_UNDER_ROWS, SHADOW_WIDTH_MM } from '../../shared/fit-constants';
import type { InnerProfile } from '../../shared/fit-geometry';
import { MASK_GLSL, type MaskUniforms } from './occlusion';

/**
 * The contact shadow (body fit design 9, R60): a soft dark band on the skin beside both band edges and under the object, strongest where
 * the object is closest to the skin. The mesh is built in the ring frame in millimetres on the skin surface, which is the inner surface
 * moved by the gap of each angle (`AngleFit.gapMm`, so a tilted or turned ring is already taken into account).
 *
 * A canvas that lies over the video cannot multiply the picture, so the shadow is black with an opacity: for a black shadow the result is the
 * same as a multiplication by one minus the opacity. It is drawn before the object, without a depth test, so the object covers it. Only
 * the half of the skin that faces the camera is drawn, and only where the mask shows skin or clothes (with no mask, inside the arm's
 * stand-in, which is where the surface lies).
 */

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * Opacity of the shadow at `distanceMm` beyond the band edge (0 under the band) where the object is `gapMm` from the skin: `SHADOW_MAX`
 * fading with the distance over `SHADOW_WIDTH_MM` and with the gap over `SHADOW_GAP_MM`. A negative gap (the object presses into the skin) counts as 0.
 */
export function shadowStrength(distanceMm: number, gapMm: number): number {
  const near = 1 - Math.min(1, Math.max(0, gapMm / SHADOW_GAP_MM));
  return SHADOW_MAX * (1 - smoothstep(0, SHADOW_WIDTH_MM, distanceMm)) * near;
}

/** The positions along the ring axis of the rows of the shadow, in millimetres, from the far edge to the other: outside, under the band, outside. */
export function shadowRows(halfWidthMm: number): number[] {
  const rows: number[] = [];
  for (let k = SHADOW_OUTER_ROWS; k >= 1; k--) rows.push(-halfWidthMm - SHADOW_WIDTH_MM * k / SHADOW_OUTER_ROWS);
  for (let m = 0; m <= SHADOW_UNDER_ROWS + 1; m++) rows.push(-halfWidthMm + 2 * halfWidthMm * m / (SHADOW_UNDER_ROWS + 1));
  for (let k = 1; k <= SHADOW_OUTER_ROWS; k++) rows.push(halfWidthMm + SHADOW_WIDTH_MM * k / SHADOW_OUTER_ROWS);
  return rows;
}

const VERTEX = /* glsl */ `
attribute float strength;
varying vec2 vView;
varying float vStrength;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vView = world.xy;
  // Only the skin that faces the camera: the far half of the ring would be a second, darker layer on the same pixels.
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vStrength = strength * smoothstep(0.05, 0.35, n.z);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
${MASK_GLSL}
uniform float uFade;
varying vec2 vView;
varying float vStrength;
void main() {
  float cover = smoothstep(0.35, 0.65, armCover(vView));
  gl_FragColor = vec4(0.0, 0.0, 0.0, vStrength * cover * uFade);
}
`;

/** The shadow mesh, or null for an object with no closed stretch. `userData.fade` is the uniform that fades it with the view. */
export function buildContactShadow(inner: InnerProfile, angles: readonly AngleFit[], uniforms: MaskUniforms): THREE.Mesh | null {
  const n = inner.anglesDeg.length;
  const slices = inner.sliceMm.length;
  if (n < 3 || slices < 1 || angles.length !== n) return null;
  const half = inner.halfWidthMm;
  const rows = shadowRows(half);
  const positions: number[] = [];
  const normals: number[] = [];
  const strengths: number[] = [];
  const valid: boolean[] = [];
  for (const y of rows) {
    // The nearest measured slice gives the inner distance at this row.
    let slice = 0;
    for (let s = 1; s < slices; s++) if (Math.abs(inner.sliceMm[s]! - y) < Math.abs(inner.sliceMm[slice]! - y)) slice = s;
    const distance = Math.max(0, Math.abs(y) - half);
    for (let j = 0; j < n; j++) {
      const inside = inner.distanceMm[slice]![j];
      const gap = angles[j]!.gapMm;
      const theta = inner.anglesDeg[j]! * Math.PI / 180;
      const ok = inside !== null && inside !== undefined && gap !== null;
      const radius = ok ? Math.max(1, inside! - gap!) : 0;
      positions.push(radius * Math.sin(theta), y, radius * Math.cos(theta));
      normals.push(Math.sin(theta), 0, Math.cos(theta));
      strengths.push(ok ? shadowStrength(distance, gap!) : 0);
      valid.push(ok);
    }
  }
  const indices: number[] = [];
  for (let r = 0; r + 1 < rows.length; r++) {
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const a = r * n + j, b = r * n + k, c = (r + 1) * n + j, d = (r + 1) * n + k;
      if (!(valid[a] && valid[b] && valid[c] && valid[d])) continue;
      indices.push(a, c, b, b, c, d);
    }
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('strength', new THREE.Float32BufferAttribute(strengths, 1));
  geometry.setIndex(indices);
  const fade = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uMask: uniforms.uMask, uMaskUv: uniforms.uMaskUv, uUseMask: uniforms.uUseMask, uFade: fade },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'contact-shadow';
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.userData.fade = fade;
  return mesh;
}
