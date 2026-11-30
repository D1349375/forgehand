import * as THREE from 'three';
import type { AngleFit } from '../../shared/fit';
import { CLASS_COLORS, FIT_RIBBON_LIFT_MM, FIT_RIBBON_OVERLAP_MM, FIT_RIBBON_WIDTH_MM, PROFILE_EDGE_INSET_MM } from '../../shared/fit-constants';
import type { InnerProfile } from '../../shared/fit-geometry';

/**
 * The fit ribbon (body fit design 8.5, R53, as changed by decision 27a): a coloured strip beside each of the two band edges, coloured per
 * angle with the class colours (green fits, vermilion presses, amber loose), so the map is where the camera sees it. Task 4 drew it on the
 * inner rim, which is edge-on from the front and hidden by the arm; the strip now lies on the skin, reaches `FIT_RIBBON_WIDTH_MM` past the
 * band edge and `FIT_RIBBON_OVERLAP_MM` back under it, so the object covers its inner end and there is no seam. The skin at an angle is the
 * inner surface moved by that angle's gap (`AngleFit.gapMm`), and the strip floats `FIT_RIBBON_LIFT_MM` above it, which keeps the depth
 * stand-in of the arm from hiding it where the object presses. The strip is built in the ring frame in millimetres. An angle where the ring is
 * open has no strip.
 */

const COLOR_OF: Record<string, THREE.Color> = {
  g: new THREE.Color(CLASS_COLORS.fits),
  r: new THREE.Color(CLASS_COLORS.presses),
  a: new THREE.Color(CLASS_COLORS.loose),
};

/** The ribbon mesh for an inner profile and the class and gap of each of its angles (`AngleFit`, in the profile's order), or null without a closed stretch. */
export function buildFitRibbon(inner: InnerProfile, angles: readonly AngleFit[]): THREE.Mesh | null {
  const n = inner.anglesDeg.length;
  const slices = inner.sliceMm.length;
  if (n < 3 || slices < 2 || angles.length !== n) return null;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // The two outermost slices are the band edges; each gets a strip on its side of the band.
  for (const row of [0, slices - 1]) {
    const side = Math.sign(inner.sliceMm[row]!) || 1;
    const edge = inner.halfWidthMm > 0 ? inner.halfWidthMm : Math.abs(inner.sliceMm[row]!) + PROFILE_EDGE_INSET_MM;
    const yInner = side * (edge - FIT_RIBBON_OVERLAP_MM);
    const yOuter = side * (edge + FIT_RIBBON_WIDTH_MM);
    const radii = inner.distanceMm[row]!.map((distance, j) => {
      const gap = angles[j]!.gapMm;
      return distance === null || distance === undefined || gap === null ? null : Math.max(1, distance - gap) + FIT_RIBBON_LIFT_MM;
    });
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const a = radii[j];
      const b = radii[k];
      const color = COLOR_OF[angles[j]!.cls];
      if (a === null || b === null || a === undefined || b === undefined || !color) continue;
      const first = positions.length / 3;
      for (const [angle, radius] of [[inner.anglesDeg[j]!, a], [inner.anglesDeg[k]!, b]] as const) {
        const theta = angle * Math.PI / 180;
        for (const y of [yInner, yOuter]) {
          positions.push(radius * Math.sin(theta), y, radius * Math.cos(theta));
          colors.push(color.r, color.g, color.b);
        }
      }
      indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
    }
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'fit-ribbon';
  mesh.frustumCulled = false;
  return mesh;
}
