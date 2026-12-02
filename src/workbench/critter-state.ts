import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToneKind } from './moments';

/**
 * The mascot's pose (workbench-ui requirement 15, decision 15). The art and its poses live in `Critter.tsx` and `critter.css`;
 * this file decides which pose is on. The picker is pure. The hooks only add the timers: how long a pop lasts and the idle startle.
 */
export type CritterState = 'lurking' | 'peek' | 'working' | 'pop' | 'happy' | 'worried';

/** How long `pop` lasts (ms). After arrival or snap it becomes `happy`; after an idle startle it becomes `lurking`. */
export const CRITTER_POP_MS = 900;
/** Idle time (ms) with no activity before the mascot pops once. `?critter-idle=<ms>` overrides it. */
export const CRITTER_IDLE_MS = 20000;
const IDLE_MIN_MS = 1000;
const IDLE_MAX_MS = 60000;

export interface CritterInput {
  /** A generate or edit request, or an agent run, is in progress. */
  working: boolean;
  cameraStarting: boolean;
  /** The transient moment of the status bar (`useMoments`). */
  tone: ToneKind | null;
  /** The state of the worn fit (`FitSummary.state`), or null when nothing is worn. */
  fit: string | null;
  /** The idle startle is on (`useIdlePop`). */
  idlePop: boolean;
}

/** The pose for the input. The first rule that matches wins, in this order. */
export function critterState(input: CritterInput): CritterState {
  if (input.working) return 'working';
  if (input.tone === 'arrival' || input.tone === 'snap') return 'pop';
  if (input.idlePop) return 'pop';
  if (input.fit === 'presses' || input.fit === 'loose') return 'worried';
  if (input.fit === 'fits') return 'happy';
  if (input.cameraStarting || input.tone === 'found') return 'peek';
  return 'lurking';
}

/**
 * The idle time from `?critter-idle=<ms>`, read from the query string. A value outside 1000 to 60000, or one that is not a number,
 * gives the default CRITTER_IDLE_MS.
 */
export function parseCritterIdle(search: string): number {
  const raw = new URLSearchParams(search).get('critter-idle');
  if (raw === null || raw.trim() === '') return CRITTER_IDLE_MS;
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms < IDLE_MIN_MS || ms > IDLE_MAX_MS) return CRITTER_IDLE_MS;
  return Math.round(ms);
}

/**
 * The pose on the page: the picker, and the end of the pop after arrival or snap. The pop lasts CRITTER_POP_MS for each new tone,
 * and then the mascot settles on `happy` (the picker's `lurking` becomes `happy` there, so a finished moment still reads as a success).
 */
export function useCritterState(input: CritterInput): CritterState {
  const { tone } = input;
  const popTone = tone === 'arrival' || tone === 'snap';
  // The tone whose pop has ended. A tone that changes starts its own pop.
  const [spent, setSpent] = useState<ToneKind | null>(null);
  useEffect(() => {
    if (!popTone) { setSpent(null); return; }
    const timer = window.setTimeout(() => setSpent(tone), CRITTER_POP_MS);
    return () => window.clearTimeout(timer);
  }, [popTone, tone]);
  const popEnded = popTone && spent === tone;
  const state = critterState({ ...input, tone: popEnded ? null : tone });
  return popEnded && state === 'lurking' ? 'happy' : state;
}

export interface IdlePopInput {
  /** True while a request, an agent run or a mouse join runs: the timer does not count then. */
  blocked: boolean;
  /** The hand status state, or null when hand control is off. A change counts as activity. */
  handState: string | null;
  idleMs: number;
}

/**
 * The idle startle (requirement 15): after `idleMs` without activity the mascot pops once for CRITTER_POP_MS. Activity is a pointer
 * move, a press, a key or a change of the hand status. A press holds the timer until it is released. While `blocked`, nothing counts.
 * The timer starts again only with new activity, so one idle period gives one startle.
 */
export function useIdlePop({ blocked, handState, idleMs }: IdlePopInput): boolean {
  const [pop, setPop] = useState(false);
  const live = useRef({ blocked, held: false, idleMs });
  const idleTimer = useRef(0);
  const popTimer = useRef(0);
  useEffect(() => {
    live.current.blocked = blocked;
    live.current.idleMs = idleMs;
    if (blocked) window.clearTimeout(idleTimer.current);
  }, [blocked, idleMs]);

  const arm = useCallback(() => {
    window.clearTimeout(idleTimer.current);
    if (live.current.blocked || live.current.held) return;
    idleTimer.current = window.setTimeout(() => {
      if (live.current.blocked || live.current.held) return;
      setPop(true);
      window.clearTimeout(popTimer.current);
      popTimer.current = window.setTimeout(() => setPop(false), CRITTER_POP_MS);
    }, live.current.idleMs);
  }, []);

  useEffect(() => {
    const activity = () => arm();
    const press = () => { live.current.held = true; window.clearTimeout(idleTimer.current); };
    const release = () => { live.current.held = false; arm(); };
    window.addEventListener('pointermove', activity);
    window.addEventListener('keydown', activity);
    window.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    arm();
    return () => {
      window.removeEventListener('pointermove', activity);
      window.removeEventListener('keydown', activity);
      window.removeEventListener('pointerdown', press);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.clearTimeout(idleTimer.current);
      window.clearTimeout(popTimer.current);
    };
  }, [arm]);

  useEffect(() => { arm(); }, [handState, arm]);
  return pop;
}
