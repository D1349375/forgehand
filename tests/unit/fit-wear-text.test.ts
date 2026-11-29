import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT } from '../../shared/body';
import { CLASS_COLORS } from '../../shared/fit-constants';
import { buildFitRibbon } from '../../src/fit/fit-ribbon';
import { openCuff } from '../fixtures/fit-bracelet';
import { demoBracelet } from '../../shared/demo-bracelet';
import { evaluateFit } from '../../shared/fit';
import { badgeText, className, FIT_UI, rangeLines, sideName, stateText, summaryLines } from '../../shared/i18n/fit';
import { createFitStore } from '../../src/fit/store';
import { dialModelOfEvaluation } from '../../src/fit/FitDial';
import { wristMeasurement } from '../fixtures/fit-bracelet';

/** The texts of body-fit Task 4 (the numbers of R54, the states of R51, the badge of R40, the status line of R78), in both languages. */
function verdict(tapeMm: number, closure: 'closed' | 'open' | 'clasp' = 'closed') {
  const store = createFitStore();
  store.setTape('circumferenceMm', tapeMm);
  return evaluateFit({
    parts: demoBracelet, choice: null, wrist: store.derived().measurement!, placement: DEFAULT_PLACEMENT, closure, clearanceMm: 13, sign: 1,
  });
}

describe('the numbers of the fit in words (R54)', () => {
  it('names the sides of the wrist', () => {
    expect([0, 90, 180, 270, 359].map(angle => sideName('zh-TW', angle))).toEqual(['手背側', '拇指側', '掌心側', '小指側', '手背側']);
    expect(sideName('en', 90)).toBe('thumb side');
  });

  it('gives the inner perimeter with the wrist and its source, the tightest and the loosest point, and the ranges, in both languages', () => {
    const { summary } = verdict(150).analysis;
    const zh = summaryLines('zh-TW', summary);
    expect(zh[0]).toMatch(/^內圍 [\d.]+ mm · 手腕 150 mm（捲尺）· 餘量 [\d.]+ mm$/);
    expect(zh.some(line => /^最緊 [-\d.]+ mm（(手背側|拇指側|掌心側|小指側)）$/.test(line))).toBe(true);
    expect(zh.some(line => /^最鬆 /.test(line))).toBe(true);
    expect(zh.some(line => /^偏鬆：/.test(line))).toBe(true);
    const en = summaryLines('en', summary);
    expect(en[0]).toMatch(/^Inside [\d.]+ mm · wrist 150 mm \(Tape measure\) · spare [\d.]+ mm$/);
    expect(en.some(line => /^Loose: /.test(line))).toBe(true);
    expect(en.join('\n')).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('lists a pressing stretch first, like 壓迫：拇指側 60°–110°', () => {
    const lines = rangeLines('zh-TW', verdict(200).analysis.summary);
    expect(lines[0]).toMatch(/^壓迫：/);
    expect(rangeLines('en', verdict(200).analysis.summary)[0]).toMatch(/^Presses: /);
  });

  it('says that an object without a ring only shows its position', () => {
    const { summary } = evaluateFit({ parts: [], choice: null, wrist: wristMeasurement(58, 38), placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 }).analysis;
    expect(summaryLines('zh-TW', summary)).toEqual(['這個物件沒有環繞手腕的部分，只顯示位置。']);
    expect(summaryLines('en', summary)).toEqual([FIT_UI.en.numbers.noRing]);
  });

  it('names every state and class in both languages', () => {
    expect(stateText('zh-TW', 'loose')).toBe('偏鬆');
    expect(stateText('zh-TW', 'presses')).toBe('壓迫');
    expect(stateText('en', 'cannot-pass')).toBe('Cannot pass the hand');
    expect(className('zh-TW', 'fits')).toBe('合適');
    expect(className('en', 'presses')).toBe('Presses');
  });
});

describe('the adjustment badge and the status line', () => {
  it('writes the badge like 調整位置 +12 mm, 調整傾斜 8° and 轉動 30° (R40)', () => {
    expect(badgeText('zh-TW', 'slide', 12)).toBe('調整位置 +12 mm');
    expect(badgeText('zh-TW', 'slide', -3.5)).toBe('調整位置 -3.5 mm');
    expect(badgeText('zh-TW', 'tilt', 8)).toBe('調整傾斜 +8°');
    expect(badgeText('zh-TW', 'roll', 30)).toBe('轉動 +30°');
    expect(badgeText('en', 'slide', 12)).toBe('Adjusting position +12 mm');
  });

  it('keeps the texts of the status line and the panel of the requirements', () => {
    expect(FIT_UI['zh-TW'].status.searching).toBe('讓手掌和手腕入鏡；手肘也入鏡時，前臂方向更準。');
    expect(FIT_UI['zh-TW'].status['load-error']).toContain('無法載入手部追蹤模型');
    expect(FIT_UI['zh-TW'].panel.toggle).toBe('試戴');
    expect(FIT_UI['zh-TW'].panel.needObject).toBe('請先建立或載入一個物件。');
    expect(FIT_UI['zh-TW'].wear.reset).toBe('回到預設位置');
    expect(FIT_UI['zh-TW'].numbers.notMeasured).toBe('尚未量測手腕');
    expect(FIT_UI['zh-TW'].wear.ringByPart({ name: '錶帶' })).toBe('依零件「錶帶」的環形定位');
    expect(FIT_UI['zh-TW'].wear.ringByBody).toBe('依物件外形定位');
  });
});

describe('the fit ribbon on the object (R53)', () => {
  it('draws a strip along the inner rim at both band edges, coloured per angle, and nothing for an open angle', () => {
    const { inner, analysis } = verdict(150);
    const ribbon = buildFitRibbon(inner!, analysis.angles)!;
    expect(ribbon.name).toBe('fit-ribbon');
    const position = ribbon.geometry.getAttribute('position');
    const color = ribbon.geometry.getAttribute('color');
    // 72 segments at each of the two edges, four vertices each.
    expect(position.count).toBe(2 * 72 * 4);
    expect(color.count).toBe(position.count);
    // The strips lie at the band edges (y = +-9 mm, within the 18 mm band) and inside the inner surface (24 mm at the face, minus 0.3).
    const ys = Array.from({ length: position.count }, (_, i) => position.getY(i));
    expect(Math.max(...ys)).toBeLessThanOrEqual(9 + 1e-6);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-9 - 1e-6);
    // 150 mm on this bracelet is amber at the face and green at the sides: both colours are in the strip.
    const amber = new THREE.Color(CLASS_COLORS.loose), green = new THREE.Color(CLASS_COLORS.fits);
    const has = (target: THREE.Color) => Array.from({ length: color.count }, (_, i) => Math.abs(color.getX(i) - target.r) + Math.abs(color.getY(i) - target.g) + Math.abs(color.getZ(i) - target.b) < 1e-5).some(Boolean);
    expect(has(amber)).toBe(true);
    expect(has(green)).toBe(true);
    ribbon.geometry.dispose();
    (ribbon.material as THREE.Material).dispose();
    // An open ring leaves a gap: fewer segments than a closed one.
    const cuff = evaluateFit({ parts: openCuff(), choice: null, wrist: wristMeasurement(58, 38), placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 });
    const open = buildFitRibbon(cuff.inner!, cuff.analysis.angles)!;
    expect(open.geometry.getAttribute('position').count).toBeLessThan(2 * 72 * 4);
    expect(buildFitRibbon({ ...cuff.inner!, distanceMm: cuff.inner!.distanceMm.map(row => row.map(() => null)) }, cuff.analysis.angles)).toBeNull();
  });
});

describe('the fit dial (R56)', () => {
  it('places the inner profile by body angle: back of the hand up, thumb side to the right', () => {
    const evaluation = verdict(150);
    const wrist = createFitStore();
    wrist.setTape('circumferenceMm', 150);
    const model = dialModelOfEvaluation(evaluation, wrist.derived().measurement!)!;
    expect(model.inner).toHaveLength(72);
    // Body angle 0 is the face of the bracelet, 24 mm from the axis (a 48 mm hole): straight up, on the dial's y axis.
    expect(model.inner[0]!.x).toBeCloseTo(0, 6);
    expect(model.inner[0]!.y).toBeCloseTo(24, 0);
    // Body angle 90 (index 18) is the thumb side, 31 mm: to the right.
    expect(model.inner[18]!.x).toBeCloseTo(31, 0);
    expect(model.inner[18]!.y).toBeCloseTo(0, 0);
    expect(model.classes).toHaveLength(72);
    expect(model.a).toBeGreaterThan(model.b);
    expect(dialModelOfEvaluation(evaluation, wrist.derived().measurement!)).not.toBeNull();
  });

  it('has no dial for an object with no ring', () => {
    const none = evaluateFit({ parts: [], choice: null, wrist: wristMeasurement(58, 38), placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 });
    expect(dialModelOfEvaluation(none, wristMeasurement(58, 38))).toBeNull();
  });
});
