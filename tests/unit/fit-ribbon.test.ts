import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT } from '../../shared/body';
import { demoBracelet } from '../../shared/demo-bracelet';
import { evaluateFit } from '../../shared/fit';
import { CLASS_COLORS, FIT_RIBBON_LIFT_MM, FIT_RIBBON_OVERLAP_MM, FIT_RIBBON_WIDTH_MM } from '../../shared/fit-constants';
import { buildFitRibbon } from '../../src/fit/fit-ribbon';
import { createFitStore } from '../../src/fit/store';
import { baseOpacityOf } from '../../src/fit/wear-view';
import { openCuff, wristMeasurement } from '../fixtures/fit-bracelet';

/** The fit ribbon on the worn object (body fit R53 and decision 27a): coloured strips on the skin beside both band edges, seen from the front. */

function verdict(tapeMm: number) {
  const store = createFitStore();
  store.setTape('circumferenceMm', tapeMm);
  return evaluateFit({
    parts: demoBracelet, choice: null, wrist: store.derived().measurement!, placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1,
  });
}

const colorsOf = (mesh: THREE.Mesh) => {
  const color = mesh.geometry.getAttribute('color');
  return Array.from({ length: color.count }, (_, i) => new THREE.Color(color.getX(i), color.getY(i), color.getZ(i)));
};
const hasColor = (list: THREE.Color[], hex: string) => {
  const target = new THREE.Color(hex);
  return list.some(c => Math.abs(c.r - target.r) + Math.abs(c.g - target.g) + Math.abs(c.b - target.b) < 1e-5);
};

describe('the fit ribbon on the object', () => {
  it('keeps the class colours of the fit map', () => {
    expect(CLASS_COLORS).toEqual({ fits: '#009E73', presses: '#D55E00', loose: '#E69F00' });
  });

  it('draws a strip beside both band edges, coloured per angle, and nothing for an open angle', () => {
    const { inner, analysis } = verdict(150);
    const ribbon = buildFitRibbon(inner!, analysis.angles)!;
    expect(ribbon.name).toBe('fit-ribbon');
    const position = ribbon.geometry.getAttribute('position');
    // 72 segments at each of the two edges, four vertices each.
    expect(position.count).toBe(2 * 72 * 4);
    expect(ribbon.geometry.getAttribute('color').count).toBe(position.count);
    // The band is 18 mm wide. Each strip lies from OVERLAP under the band edge to WIDTH beyond it, on its own side, so the camera sees it beside the band.
    const ys = Array.from({ length: position.count }, (_, i) => position.getY(i));
    expect(Math.max(...ys)).toBeCloseTo(9 + FIT_RIBBON_WIDTH_MM, 6);
    expect(Math.min(...ys)).toBeCloseTo(-(9 + FIT_RIBBON_WIDTH_MM), 6);
    expect(Math.min(...ys.map(Math.abs))).toBeCloseTo(9 - FIT_RIBBON_OVERLAP_MM, 6);
    expect(ys.filter(y => Math.abs(y) > 9).length).toBe(position.count / 2);
    // 150 mm on this bracelet is amber at the face and green at the sides: both colours are in the strip, and the vermilion is not.
    const colors = colorsOf(ribbon);
    expect(hasColor(colors, CLASS_COLORS.loose)).toBe(true);
    expect(hasColor(colors, CLASS_COLORS.fits)).toBe(true);
    expect(hasColor(colors, CLASS_COLORS.presses)).toBe(false);
    ribbon.geometry.dispose();
    (ribbon.material as THREE.Material).dispose();
  });

  it('lies on the skin, lifted above it: the inner surface moved by the gap, plus FIT_RIBBON_LIFT_MM', () => {
    const { inner, analysis } = verdict(150);
    const ribbon = buildFitRibbon(inner!, analysis.angles)!;
    const position = ribbon.geometry.getAttribute('position');
    // The first quad is the first angle of the first edge: vertices 0 and 1 (inner and outer end) are at angle 0, the face of the bracelet.
    const radius = (i: number) => Math.hypot(position.getX(i), position.getZ(i));
    const skin = inner!.distanceMm[0]![0]! - analysis.angles[0]!.gapMm!;
    expect(radius(0)).toBeCloseTo(skin + FIT_RIBBON_LIFT_MM, 4);
    expect(radius(1)).toBeCloseTo(radius(0), 5);
    ribbon.geometry.dispose();
    (ribbon.material as THREE.Material).dispose();
  });

  it('sits outside the inner surface where the object presses, so the depth stand-in of the arm cannot hide it', () => {
    const { inner, analysis } = verdict(200);
    const ribbon = buildFitRibbon(inner!, analysis.angles)!;
    expect(hasColor(colorsOf(ribbon), CLASS_COLORS.presses)).toBe(true);
    const position = ribbon.geometry.getAttribute('position');
    // Quads of the first edge come in angle order, four vertices each.
    let checked = 0;
    for (let j = 0; j < 72; j++) {
      const gap = analysis.angles[j]!.gapMm!;
      if (gap >= 0) continue;
      const radius = Math.hypot(position.getX(4 * j), position.getZ(4 * j));
      expect(radius).toBeGreaterThan(inner!.distanceMm[0]![j]! + FIT_RIBBON_LIFT_MM - 1e-9);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    ribbon.geometry.dispose();
    (ribbon.material as THREE.Material).dispose();
  });

  it('leaves a gap where the ring is open and gives nothing for a ring that is open everywhere', () => {
    const cuff = evaluateFit({ parts: openCuff(), choice: null, wrist: wristMeasurement(58, 38), placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 });
    const open = buildFitRibbon(cuff.inner!, cuff.analysis.angles)!;
    expect(open.geometry.getAttribute('position').count).toBeLessThan(2 * 72 * 4);
    open.geometry.dispose();
    (open.material as THREE.Material).dispose();
    expect(buildFitRibbon({ ...cuff.inner!, distanceMm: cuff.inner!.distanceMm.map(row => row.map(() => null)) }, cuff.analysis.angles)).toBeNull();
  });
});

describe('the base opacity of a worn material (review of Task 5)', () => {
  it('is remembered when first collected, so a later collection during a fade does not take the fade for it', () => {
    const material = new THREE.MeshBasicMaterial({ opacity: 0.3, transparent: true });
    expect(baseOpacityOf(material)).toBe(0.3);
    // The view fades out and the fit changes (a new ribbon): the materials are collected again while their opacity is 0.
    material.opacity = 0;
    expect(baseOpacityOf(material)).toBe(0.3);
    expect(baseOpacityOf(new THREE.MeshStandardMaterial())).toBe(1);
    material.dispose();
  });
});
