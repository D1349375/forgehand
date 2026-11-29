import * as THREE from 'three';
import type { AngleFit } from '../../shared/fit';
import { CLASS_COLORS, FIT_RIBBON_INSET_MM, FIT_RIBBON_WIDTH_MM } from '../../shared/fit-constants';
import type { InnerProfile } from '../../shared/fit-geometry';

/**
 * The fit ribbon (body fit design 8.5, R53): a strip along the inner rim at each of the two band edges, coloured per angle with the
 * class colours (green fits, vermilion presses, amber loose), so the map sits on the object where it presses. The strip is built in the
 * ring frame in millimetres, `FIT_RIBBON_WIDTH_MM` wide and `FIT_RIBBON_INSET_MM` inside the inner surface, and is hidden by the depth
 * proxy of the arm like the object itself. An angle where the ring is open has no strip.
 */

const COLOR_OF: Record<string, THREE.Color> = {
  g: new THREE.Color(CLASS_COLORS.fits),
  r: new THREE.Color(CLASS_COLORS.presses),
  a: new THREE.Color(CLASS_COLORS.loose),
};

/** The ribbon mesh for an inner profile and the class of each of its angles (`AngleFit.cls`, in the profile's order), or null without a closed stretch. */
export function buildFitRibbon(inner: InnerProfile, angles: readonly AngleFit[]): THREE.Mesh | null {
  const n = inner.anglesDeg.length;
  const slices = inner.sliceMm.length;
  if (n < 3 || slices < 2 || angles.length !== n) return null;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const half = FIT_RIBBON_WIDTH_MM / 2;
  // The two outermost slices are the band edges; the strip lies inside the band, its outer edge on the band edge.
  for (const row of [0, slices - 1]) {
    const y = inner.sliceMm[row]!;
    const centre = y - Math.sign(y) * (FIT_RIBBON_WIDTH_MM / 2 - 0.5);
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const a = inner.distanceMm[row]![j];
      const b = inner.distanceMm[row]![k];
      const color = COLOR_OF[angles[j]!.cls];
      if (a === null || b === null || a === undefined || b === undefined || !color) continue;
      const first = positions.length / 3;
      for (const [angle, distance] of [[inner.anglesDeg[j]!, a], [inner.anglesDeg[k]!, b]] as const) {
        const theta = angle * Math.PI / 180;
        const radius = Math.max(0, distance - FIT_RIBBON_INSET_MM);
        for (const side of [-half, half]) {
          positions.push(radius * Math.sin(theta), centre + side, radius * Math.cos(theta));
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
