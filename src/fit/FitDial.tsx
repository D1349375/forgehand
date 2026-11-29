import type { FitSummary, WristMeasurement } from '../../shared/body';
import type { AngleFit, FitEvaluation } from '../../shared/fit';
import { CLASS_CHARS, CLASS_COLORS } from '../../shared/fit-constants';
import type { InnerProfile } from '../../shared/fit-geometry';
import { FIT_UI, rangeLines, sideName } from '../../shared/i18n/fit';
import type { Lang } from '../../shared/i18n/lang';

/**
 * The fit dial (body fit design 8.5, R56): the wrist's ellipse and the ring's inner profile seen along the arm, coloured per
 * angle with the same classes as the ribbon, with the four side names. A pressing stretch is dashed, so the picture reads without
 * colour; the same ranges are listed as text for a reader that does not see the picture. The fit card of Task 6 reuses it.
 */

export interface DialPoint { x: number; y: number }
export interface DialModel {
  /** Semi-axes of the wrist in millimetres: `a` across (thumb to little finger), `b` through (back of the hand to the palm). */
  a: number;
  b: number;
  /** The inner profile by body angle (index i is the angle `i * 360 / n`): `x` toward the thumb side, `y` toward the back of the hand. Null where the ring is open. */
  inner: (DialPoint | null)[];
  /** One class character per body angle, as `FitSummary.classes`. */
  classes: string;
}

/** The dial of a fit: the narrowest slice of the inner profile, placed by body angle. Null when there is no ring to draw. */
export function dialModelOf(inner: InnerProfile | null, angles: readonly AngleFit[], summary: FitSummary, wrist: Pick<WristMeasurement, 'width' | 'thickness'>): DialModel | null {
  if (!inner || summary.state === 'no-ring' || angles.length === 0) return null;
  const n = angles.length;
  const step = 360 / n;
  let slice = 0;
  let best = Infinity;
  inner.distanceMm.forEach((row, index) => {
    const mean = row.reduce<number>((sum, value) => sum + (value ?? 1000), 0) / row.length;
    if (mean < best) { best = mean; slice = index; }
  });
  const points: (DialPoint | null)[] = new Array<DialPoint | null>(n).fill(null);
  angles.forEach((angle, j) => {
    const distance = inner.distanceMm[slice]![j];
    const slot = Math.round(angle.bodyDeg / step) % n;
    if (distance === null || distance === undefined) return;
    const phi = angle.bodyDeg * Math.PI / 180;
    points[slot] = { x: distance * Math.sin(phi), y: distance * Math.cos(phi) };
  });
  return { a: wrist.width.mm / 2, b: wrist.thickness.mm / 2, inner: points, classes: summary.classes };
}

/** The dial of an evaluation, or null. */
export const dialModelOfEvaluation = (evaluation: FitEvaluation, wrist: Pick<WristMeasurement, 'width' | 'thickness'>): DialModel | null =>
  dialModelOf(evaluation.inner, evaluation.analysis.angles, evaluation.analysis.summary, wrist);

const COLOR_OF: Record<string, string> = { [CLASS_CHARS.fits]: CLASS_COLORS.fits, [CLASS_CHARS.presses]: CLASS_COLORS.presses, [CLASS_CHARS.loose]: CLASS_COLORS.loose };
const SIZE = 160;

export function FitDial({ model, summary, lang }: { model: DialModel; summary: FitSummary; lang: Lang }) {
  const text = FIT_UI[lang];
  const reach = Math.max(model.a, model.b, ...model.inner.map(point => (point ? Math.hypot(point.x, point.y) : 0)));
  const scale = (SIZE / 2 - 22) / reach;
  const centre = SIZE / 2;
  // Body angle 0 (back of the hand) is up and 90 (thumb side) is to the right.
  const at = (point: DialPoint) => ({ x: centre + point.x * scale, y: centre - point.y * scale });
  const n = model.inner.length;
  const segments: { from: DialPoint; to: DialPoint; cls: string }[] = [];
  for (let i = 0; i < n; i++) {
    const from = model.inner[i], to = model.inner[(i + 1) % n];
    if (from && to) segments.push({ from, to, cls: model.classes[i] ?? CLASS_CHARS.open });
  }
  const lines = rangeLines(lang, summary);
  return <figure className="fit-dial" data-testid="fit-dial">
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img" aria-label={text.dial.label}>
      <ellipse cx={centre} cy={centre} rx={model.a * scale} ry={model.b * scale} fill="#ffffff14" stroke="#deebf1" strokeWidth={1.2} aria-label={text.dial.wrist} />
      {segments.map(({ from, to, cls }, index) => {
        const a = at(from), b = at(to);
        return <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COLOR_OF[cls] ?? '#888'} strokeWidth={3} strokeLinecap="butt"
          strokeDasharray={cls === CLASS_CHARS.presses ? '3 2' : undefined} data-class={cls} />;
      })}
      <text x={centre} y={10} textAnchor="middle" fontSize={9} fill="#a0c5d3">{sideName(lang, 0)}</text>
      <text x={SIZE - 4} y={centre + 3} textAnchor="end" fontSize={9} fill="#a0c5d3">{sideName(lang, 90)}</text>
      <text x={centre} y={SIZE - 4} textAnchor="middle" fontSize={9} fill="#a0c5d3">{sideName(lang, 180)}</text>
      <text x={4} y={centre + 3} textAnchor="start" fontSize={9} fill="#a0c5d3">{sideName(lang, 270)}</text>
    </svg>
    <figcaption className="fit-dial-text">
      <ul>{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </figcaption>
  </figure>;
}
