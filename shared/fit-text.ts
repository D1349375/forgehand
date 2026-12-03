import type { Closure, FitClass, FitSummary, Measured, ScaleSource } from './body';
import { CLASS_CHARS } from './fit-constants';
import { classRuns, type ClassRun } from './fit';
import { FIT_MESSAGES } from './i18n/fit';
import type { Lang } from './i18n/lang';
/**
 * Body-fit text helpers (english-ui R13, R53). The texts live in `FIT_MESSAGES` (`shared/i18n/fit.ts`). Each older export
 * keeps its name and returns the Traditional Chinese text; the `…For(lang, …)` variants return the text in a language.
 * The table is read inside functions only, because `shared/i18n/fit.ts` imports `formatMm` from this file.
 */

const roundTenth = (value: number) => Math.round(value * 10) / 10 + 0;

/** A length in millimetres with at most one decimal: `58`, `1.5`. */
export const formatMm = (value: number): string => String(roundTenth(value));

const words = (lang: Lang) => FIT_MESSAGES[lang];

export const sourceLabelFor = (lang: Lang, source: ScaleSource): string => words(lang).source[source];
export const sourceLabel = (source: ScaleSource): string => sourceLabelFor('zh-TW', source);

/** Side of the wrist for a body angle: 0 back of the hand, 90 thumb side, 180 palm side, 270 little-finger side (R54). */
export function sideLabelFor(lang: Lang, angleDeg: number): string {
  const angle = ((angleDeg % 360) + 360) % 360;
  if (angle < 45 || angle >= 315) return words(lang).side.back;
  if (angle < 135) return words(lang).side.thumb;
  if (angle < 225) return words(lang).side.palm;
  return words(lang).side.little;
}
export const sideLabel = (angleDeg: number): string => sideLabelFor('zh-TW', angleDeg);

/** A number with its source and, when it has one, its spread: `165 mm（捲尺）`, `155 mm ± 1.2 mm（相機估計）` (R8, R73). */
export function formatMeasuredFor(lang: Lang, value: Measured): string {
  const spread = value.spreadMm === null ? '' : ` ± ${formatMm(value.spreadMm)} mm`;
  return words(lang).measured({ value: formatMm(value.mm), spread, source: sourceLabelFor(lang, value.source) });
}
export const formatMeasured = (value: Measured): string => formatMeasuredFor('zh-TW', value);

export const classLabelFor = (lang: Lang, cls: FitClass): string => words(lang).classes[cls];
export const classLabel = (cls: FitClass): string => classLabelFor('zh-TW', cls);

export const clearanceLabelFor = (lang: Lang, preset: 'snug' | 'comfort' | 'loose' | 'custom'): string => words(lang).clearance[preset];
export const clearanceLabel = (preset: 'snug' | 'comfort' | 'loose' | 'custom'): string => clearanceLabelFor('zh-TW', preset);

export const closureLabelFor = (lang: Lang, closure: Closure): string => words(lang).closure[closure];
export const closureLabel = (closure: Closure): string => closureLabelFor('zh-TW', closure);

const CLASS_OF_CHAR: Record<string, FitClass> = { [CLASS_CHARS.fits]: 'fits', [CLASS_CHARS.presses]: 'presses', [CLASS_CHARS.loose]: 'loose' };

/** The sentences of the body-fit panel and the agent, in one language. Functions take flat values, computed by the caller. */
export function fitTextFor(lang: Lang) {
  const t = words(lang);
  return {
    thicknessAssumed: t.thicknessAssumed,
    tapeRange: (min: number, max: number) => t.tapeRange({ min: String(min), max: String(max) }),
    tapeInconsistent: t.tapeInconsistent,
    wristResult: (width: Measured, thickness: Measured, circumference: Measured) =>
      t.wristResult({ width: formatMm(width.mm), thickness: formatMm(thickness.mm), circumference: formatMeasuredFor(lang, circumference) }),
    /** The camera estimate against the tape (R27, R111): `相機估計 155 mm，捲尺 165 mm，相機偏小 10 mm（6.1%）`. */
    cameraError: (cameraMm: number, tapeMm: number, cameraSource: ScaleSource = 'estimate') => {
      const difference = cameraMm - tapeMm;
      const percent = tapeMm > 0 ? Math.abs(difference) / tapeMm * 100 : 0;
      const verdict = roundTenth(Math.abs(difference)) === 0
        ? t.cameraSame
        : t.cameraOff({ direction: difference < 0 ? t.direction.small : t.direction.large, diff: formatMm(Math.abs(difference)), percent: percent.toFixed(1) });
      return t.cameraError({ source: sourceLabelFor(lang, cameraSource), camera: formatMm(cameraMm), tape: formatMm(tapeMm), verdict });
    },
    closureTitle: t.closureTitle,
    cannotPass: t.cannotPass,
    cannotPassState: t.cannotPassState,
    axisBlocked: t.axisBlocked,
    noRing: t.noRing,
    inner: (summary: FitSummary) => t.inner({
      inner: formatMm(summary.innerMm ?? 0), wrist: formatMeasuredFor(lang, summary.wrist), spare: formatMm(summary.spareMm ?? 0),
    }),
    opening: (openingDeg: number, openingAtDeg: number) => t.opening({ deg: formatMm(openingDeg), side: sideLabelFor(lang, openingAtDeg) }),
    tightest: (summary: FitSummary) => t.tightest({ mm: formatMm(summary.minGap.mm), side: sideLabelFor(lang, summary.minGap.angleDeg) }),
    loosest: (summary: FitSummary) => t.loosest({ mm: formatMm(summary.maxGap.mm), side: sideLabelFor(lang, summary.maxGap.angleDeg) }),
    /** `壓迫：拇指側 60°–110°`; the side is the one of the run's middle angle. */
    range: (cls: FitClass, run: ClassRun) => t.range({
      cls: classLabelFor(lang, cls), side: sideLabelFor(lang, run.midDeg), from: formatMm(run.fromDeg), to: formatMm(run.toDeg),
    }),
    noMeasurement: t.noMeasurement,
    noRingToFit: t.noRingToFit,
    fitOutOfRange: t.fitOutOfRange,
    resizeRound: t.resizeRound,
    jointNotFollowed: t.jointNotFollowed,
    resizeExplanation: (partName: string) => t.resizeExplanation({ part: partName }),
    resizeButton: t.resizeButton,
    resizeNeedsAi: t.resizeNeedsAi,
  };
}

/**
 * The Traditional Chinese texts under their old names (`FIT_TEXT.fitOutOfRange`, `FIT_TEXT.range(…)` and so on).
 * Read at call time through a proxy, so the import order of the two files does not matter.
 */
export const FIT_TEXT: ReturnType<typeof fitTextFor> = new Proxy({} as ReturnType<typeof fitTextFor>, {
  get: (_target, key) => Reflect.get(fitTextFor('zh-TW'), key),
});

/** The angle ranges of every class of a summary, worst first: 壓迫, 偏鬆, 合適 (R54). */
export function rangeLinesFor(lang: Lang, summary: FitSummary): string[] {
  const order: FitClass[] = ['presses', 'loose', 'fits'];
  const runs = classRuns(summary.classes);
  const text = fitTextFor(lang);
  return order.flatMap(cls => runs.filter(run => CLASS_OF_CHAR[run.cls] === cls).map(run => text.range(cls, run)));
}
export const rangeLines = (summary: FitSummary): string[] => rangeLinesFor('zh-TW', summary);

/**
 * The numbers of R54 as lines: inner perimeter with wrist and spare (or the opening, or the no-ring
 * notice), the tightest and loosest point, and the class ranges.
 */
export function summaryLinesFor(lang: Lang, summary: FitSummary): string[] {
  const text = fitTextFor(lang);
  if (summary.state === 'no-ring') return [text.noRing];
  const lines: string[] = [];
  if (summary.openingDeg !== null && summary.openingAtDeg !== null) lines.push(text.opening(summary.openingDeg, summary.openingAtDeg));
  else if (summary.innerMm !== null) lines.push(text.inner(summary));
  if (summary.state === 'cannot-pass') lines.push(text.cannotPass);
  else lines.push(text.tightest(summary), text.loosest(summary), ...rangeLinesFor(lang, summary));
  return lines;
}
export const summaryLines = (summary: FitSummary): string[] => summaryLinesFor('zh-TW', summary);

/**
 * The result line of `fit_to_body` (R68): `已調整：內圍 171 mm，手腕 165 mm（捲尺），餘量 6 mm（貼合）。全部角度合適。`
 * When some angle is still tight or loose it names the sides and offers another try.
 */
export function fitResultLineFor(lang: Lang, summary: FitSummary, clearancePreset: 'snug' | 'comfort' | 'loose' | 'custom'): string {
  const text = fitTextFor(lang);
  if (summary.state === 'no-ring') return text.noRing;
  const head = summary.innerMm === null
    ? words(lang).fitResult.adjustedOpening({
      opening: text.opening(summary.openingDeg ?? 0, summary.openingAtDeg ?? 0), wrist: formatMeasuredFor(lang, summary.wrist),
    })
    : words(lang).fitResult.adjustedInner({
      inner: formatMm(summary.innerMm), wrist: formatMeasuredFor(lang, summary.wrist), spare: formatMm(summary.spareMm ?? 0),
      preset: clearanceLabelFor(lang, clearancePreset),
    });
  if (summary.state === 'cannot-pass') return `${head}${text.cannotPass}`;
  if (summary.state === 'fits') return `${head}${words(lang).fitResult.allFit}`;
  const problems = rangeLinesFor(lang, summary).filter(line => !line.startsWith(classLabelFor(lang, 'fits')));
  return `${head}${words(lang).fitResult.someProblems({ problems: problems.join(words(lang).listSeparator) })}`;
}
export const fitResultLine = (summary: FitSummary, clearancePreset: 'snug' | 'comfort' | 'loose' | 'custom'): string =>
  fitResultLineFor('zh-TW', summary, clearancePreset);
