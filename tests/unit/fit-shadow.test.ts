import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT } from '../../shared/body';
import { demoBracelet } from '../../shared/demo-bracelet';
import { evaluateFit } from '../../shared/fit';
import { SHADOW_GAP_MM, SHADOW_MAX, SHADOW_WIDTH_MM } from '../../shared/fit-constants';
import { createMaskLayer } from '../../src/fit/occlusion';
import { buildContactShadow, shadowRows, shadowStrength } from '../../src/fit/shadow';
import { createFitStore } from '../../src/fit/store';
import { openCuff, wristMeasurement } from '../fixtures/fit-bracelet';

/** The contact shadow on the skin (body fit Task 5, R60). */

function verdict(tapeMm: number) {
  const store = createFitStore();
  store.setTape('circumferenceMm', tapeMm);
  return evaluateFit({
    parts: demoBracelet, choice: null, wrist: store.derived().measurement!, placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1,
  });
}

describe('the strength of the shadow', () => {
  it('is SHADOW_MAX at the band edge where the object touches the skin, and fades over SHADOW_WIDTH_MM', () => {
    expect(shadowStrength(0, 0)).toBeCloseTo(SHADOW_MAX, 12);
    expect(shadowStrength(SHADOW_WIDTH_MM, 0)).toBe(0);
    expect(shadowStrength(SHADOW_WIDTH_MM + 5, 0)).toBe(0);
    let last = SHADOW_MAX;
    for (let d = 0.5; d <= SHADOW_WIDTH_MM; d += 0.5) {
      const now = shadowStrength(d, 0);
      expect(now).toBeLessThanOrEqual(last + 1e-12);
      last = now;
    }
    expect(shadowStrength(SHADOW_WIDTH_MM / 2, 0)).toBeCloseTo(SHADOW_MAX / 2, 9);
  });

  it('is darker the closer the object is to the skin, and strongest when it presses in', () => {
    expect(shadowStrength(0, SHADOW_GAP_MM)).toBe(0);
    expect(shadowStrength(0, SHADOW_GAP_MM + 10)).toBe(0);
    expect(shadowStrength(0, SHADOW_GAP_MM / 2)).toBeCloseTo(SHADOW_MAX / 2, 9);
    expect(shadowStrength(0, -3)).toBeCloseTo(SHADOW_MAX, 12);
    expect(shadowStrength(0, 1)).toBeGreaterThan(shadowStrength(0, 2));
  });
});

describe('the rows of the shadow', () => {
  it('run from beyond one band edge to beyond the other, through the band, in order', () => {
    const rows = shadowRows(9);
    expect(rows[0]).toBeCloseTo(-9 - SHADOW_WIDTH_MM, 9);
    expect(rows[rows.length - 1]).toBeCloseTo(9 + SHADOW_WIDTH_MM, 9);
    expect(rows.some(y => Math.abs(y + 9) < 1e-9)).toBe(true);
    expect(rows.some(y => Math.abs(y - 9) < 1e-9)).toBe(true);
    for (let i = 1; i < rows.length; i++) expect(rows[i]).toBeGreaterThan(rows[i - 1]!);
  });
});

describe('the shadow mesh', () => {
  it('lies on the skin, is darkest at the band edge and nothing beyond SHADOW_WIDTH_MM, and shares the mask uniforms', () => {
    const { inner, analysis } = verdict(150);
    const layer = createMaskLayer();
    const mesh = buildContactShadow(inner!, analysis.angles, layer.uniforms)!;
    expect(mesh.name).toBe('contact-shadow');
    const material = mesh.material as THREE.ShaderMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthTest).toBe(false);
    expect(material.uniforms.uMask).toBe(layer.uniforms.uMask);
    expect(material.uniforms.uUseMask).toBe(layer.uniforms.uUseMask);
    expect(mesh.userData.fade).toBe(material.uniforms.uFade);
    const rows = shadowRows(inner!.halfWidthMm);
    const position = mesh.geometry.getAttribute('position');
    const strength = mesh.geometry.getAttribute('strength');
    expect(position.count).toBe(rows.length * 72);
    // Every vertex at a row on the skin: the inner distance of its slice minus the gap of its angle.
    const edge = rows.findIndex(y => Math.abs(y - inner!.halfWidthMm) < 1e-9);
    const slice = inner!.sliceMm.length - 1;
    for (const j of [0, 18, 36, 54]) {
      const i = edge * 72 + j;
      expect(Math.hypot(position.getX(i), position.getZ(i))).toBeCloseTo(inner!.distanceMm[slice]![j]! - analysis.angles[j]!.gapMm!, 4);
      expect(strength.getX(i)).toBeCloseTo(shadowStrength(0, analysis.angles[j]!.gapMm!), 6);
    }
    let max = 0;
    for (let i = 0; i < position.count; i++) {
      const beyond = Math.abs(position.getY(i)) - inner!.halfWidthMm;
      max = Math.max(max, strength.getX(i));
      if (beyond >= SHADOW_WIDTH_MM - 1e-9) expect(strength.getX(i)).toBe(0);
    }
    expect(max).toBeLessThanOrEqual(SHADOW_MAX + 1e-9);
    expect(max).toBeGreaterThan(0.1);
    // The normal of each vertex points away from the ring axis; the shader draws only the half that faces the camera.
    const normal = mesh.geometry.getAttribute('normal');
    expect(Math.hypot(normal.getX(5), normal.getZ(5))).toBeCloseTo(1, 6);
    expect(mesh.geometry.getIndex()!.count).toBeGreaterThan(0);
    // Under 2 000 triangles (design 9).
    expect(mesh.geometry.getIndex()!.count / 3).toBeLessThan(2000);
    mesh.geometry.dispose();
    material.dispose();
    layer.dispose();
  });

  it('skips the cells of an open ring and gives nothing for a ring that is open everywhere', () => {
    const cuff = evaluateFit({ parts: openCuff(), choice: null, wrist: wristMeasurement(58, 38), placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 });
    const layer = createMaskLayer();
    const full = buildContactShadow(verdict(150).inner!, verdict(150).analysis.angles, layer.uniforms)!;
    const open = buildContactShadow(cuff.inner!, cuff.analysis.angles, layer.uniforms)!;
    expect(open.geometry.getIndex()!.count).toBeLessThan(full.geometry.getIndex()!.count);
    const closedNowhere = { ...cuff.inner!, distanceMm: cuff.inner!.distanceMm.map(row => row.map(() => null)) };
    expect(buildContactShadow(closedNowhere, cuff.analysis.angles, layer.uniforms)).toBeNull();
    for (const mesh of [full, open]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
    layer.dispose();
  });
});
