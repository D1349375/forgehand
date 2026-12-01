import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import { MOMENT_TEXT } from '../i18n/workbench-text';
import './moments.css';

/**
 * A little mischief and a slight chill (workbench-ui decision 11). Six small moments, each made only of our own shapes
 * (CSS and inline SVG) and our own words in `MOMENT_TEXT`:
 *
 *   1. start         an eye in the empty workspace's reticle, and a line under the message     StartPupil, StartLine
 *   2. working       three flames while the agent or a request is building                     WorkingLine
 *   3. arrival       a soft glow at the window edge, a tag and a line when a model appears     ArrivalGlow, ArrivalTag, ArrivalLine
 *   4. snap          two rings that clasp when a joint is made                                 SnapLine
 *   5. camera        an eye that opens while the camera starts, two dots when hands are found  CameraLine
 *   6. error         one line under the camera error                                           CameraErrorLine
 *
 * To remove one: delete its component here, its block in `moments.css`, its entry in `MOMENT_TEXT`, its use in `App.tsx`
 * and its branch in `useMoments`. Every line says what to do next, none of them moves over the scene during an action, nothing
 * flashes, and `prefers-reduced-motion` turns the motion off (see `moments.css`).
 */

const TONE_MS = 4500;

/** The three transient moments, as the status bar shows them: only one line at a time, the latest wins. */
export type ToneKind = 'arrival' | 'snap' | 'found';

export interface MomentsInput {
  objectCount: number;
  jointCount: number;
  /** The hand status state of the camera view (`hint` until a hand has been seen), or null when hand control is off. */
  handState: string | null;
}

/**
 * Which transient moment is on, from the edges of the page's state. `arrival` when the object count goes up, `snap` when the
 * joint count goes up, `found` when the hint "raise your hands" gives way to a seen hand. Each lasts `TONE_MS`.
 */
export function useMoments(input: MomentsInput): { tone: ToneKind | null; arrivalKey: number } {
  const [tone, setTone] = useState<ToneKind | null>(null);
  const [arrivalKey, setArrivalKey] = useState(0);
  const last = useRef(input);
  const timer = useRef(0);
  useEffect(() => {
    const before = last.current;
    last.current = input;
    let next: ToneKind | null = null;
    if (input.objectCount > before.objectCount) { next = 'arrival'; setArrivalKey(key => key + 1); }
    else if (input.jointCount > before.jointCount) next = 'snap';
    else if (before.handState === 'hint' && input.handState === 'hidden') next = 'found';
    if (!next) return;
    setTone(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTone(null), TONE_MS);
  }, [input.objectCount, input.jointCount, input.handState]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { tone, arrivalKey };
}

function ToneLine({ kind, children, icon }: { kind: string; children: ReactNode; icon: ReactNode }) {
  return <p className={`tone-line moment-${kind}`} data-moment={kind}>{icon}<span>{children}</span></p>;
}

/** 1. The pupil that drifts and blinks inside the empty workspace's reticle. */
export function StartPupil() {
  return <b className="moment-pupil" aria-hidden="true" />;
}
export function StartLine({ lang }: { lang: Lang }) {
  return <p className="moment-start-line">{MOMENT_TEXT[lang].start.line}</p>;
}

/** 2. Three small flames while something is being built. */
export function WorkingLine({ lang }: { lang: Lang }) {
  const flame = 'M5 0C8 4 9 6 9 8A4 4 0 0 1 1 8C1 6 2 4 5 0Z';
  return <ToneLine kind="working" icon={<svg className="moment-flames" width="34" height="12" viewBox="0 0 34 12" aria-hidden="true">
    {[0, 12, 24].map((x, index) => <path key={x} className={`flame flame-${index}`} d={flame} transform={`translate(${x} 0) scale(.9)`} />)}
  </svg>}>{MOMENT_TEXT[lang].working.line}</ToneLine>;
}

/** 3. A soft glow at the window edge (over the whole window, only near its edges), a tag beside the name and a line. */
export function ArrivalGlow({ animationKey }: { animationKey: number }) {
  return <div key={animationKey} className="moment-arrival-glow" aria-hidden="true" />;
}
export function ArrivalTag({ lang }: { lang: Lang }) {
  return <span className="moment-arrival-tag">{MOMENT_TEXT[lang].arrival.tag}</span>;
}
export function ArrivalLine({ lang }: { lang: Lang }) {
  return <ToneLine kind="arrival" icon={<svg className="moment-ring" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5" /></svg>}>{MOMENT_TEXT[lang].arrival.line}</ToneLine>;
}

/** 4. Two rings that clasp. */
export function SnapLine({ lang }: { lang: Lang }) {
  return <ToneLine kind="snap" icon={<svg className="moment-clasp" width="30" height="14" viewBox="0 0 30 14" aria-hidden="true">
    <circle className="ring ring-a" cx="10" cy="7" r="5" /><circle className="ring ring-b" cx="20" cy="7" r="5" />
  </svg>}>{MOMENT_TEXT[lang].snap.line}</ToneLine>;
}

/** 5. An eye that opens while the camera starts; two dots once hands are found. */
export function CameraLine({ lang, kind }: { lang: Lang; kind: 'starting' | 'found' }) {
  const eye = <svg className={`moment-eye eye-${kind}`} width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
    <path className="lid" d="M1 7C6 0 20 0 25 7C20 14 6 14 1 7Z" /><circle className="iris" cx="13" cy="7" r="3" />
  </svg>;
  const hands = <svg className="moment-hands" width="26" height="14" viewBox="0 0 26 14" aria-hidden="true"><circle className="dot dot-a" cx="8" cy="7" r="3" /><circle className="dot dot-b" cx="18" cy="7" r="3" /></svg>;
  return <ToneLine kind={`camera-${kind}`} icon={kind === 'starting' ? eye : hands}>{kind === 'starting' ? MOMENT_TEXT[lang].cameraStarting.line : MOMENT_TEXT[lang].handsFound.line}</ToneLine>;
}

/** 6. One line under the camera error: the camera did not wake, the model is still here. */
export function CameraErrorLine({ lang }: { lang: Lang }) {
  return <span className="moment-camera-error">{MOMENT_TEXT[lang].cameraError.line}</span>;
}
