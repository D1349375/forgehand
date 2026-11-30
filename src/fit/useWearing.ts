import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { Matrix4 } from 'three';
import type { FitSummary, WristMeasurement } from '../../shared/body';
import { armProfileOf, defaultArm, evaluateFit, type FitEvaluation } from '../../shared/fit';
import { DEFAULT_BAND_OFFSET_MM, FIT_RECOMPUTE_MIN_MS, PALM_WIDTH_FALLBACK_MM } from '../../shared/fit-constants';
import { ringCandidates, ringFrame, wornParts, type RingCandidate, type RingSetup } from '../../shared/fit-geometry';
import { badgeText } from '../../shared/i18n/fit';
import type { Lang } from '../../shared/i18n/lang';
import type { Workspace } from '../../shared/workspace';
import { handSample, landmarkToClient } from '../hands/mapping';
import type { HandSample } from '../hands/types';
import type { HandSource } from '../hands/useHandTracking';
import type { ArmSide } from '../try-on/arm-pose';
import { AdjustMachine, adjustLossMs, type AdjustAnchor } from './adjust';
import { axesOf, poseHand, type WearSample } from './anchor';
import { bodySign, PLACEHOLDER_WRIST, pictureSide, ringKind, trueSide, wornObjects, type RingKind, type WornObject } from './placement';
import type { FitStore } from './store';
import type { BodyViewWorn } from './wear-view';

/**
 * Wearing, for the page (body fit design 8): the worn set and its ring, the fit evaluation (recomputed only when the model, the
 * placement, the measurement, the clearance or the closure changes, and at most ten times a second, R57 and R109), the `BodyViewWorn`
 * the scene draws, and the adjustment of the placement by the other hand. Nothing here touches the workspace: a placement is session
 * state, never an undo step (R3, R36).
 */

/** The badge element next to the worn object. It is updated without a React render (R109). */
export interface AdjustBadgeHandle {
  show(text: string, clientX: number, clientY: number): void;
  hide(): void;
}

export interface WearingApi {
  /** What the scene draws, or null while nothing is worn. */
  worn: BodyViewWorn | null;
  wornId: string | null;
  /** True side of the worn arm; the right arm until a hand has been found or the user chose one. */
  side: ArmSide;
  /** The side is the user's choice or comes from a tracked hand. */
  sideKnown: boolean;
  /** The picture side to prefer when the user chose a hand; null for automatic. */
  preferredPictureSide: ArmSide | null;
  measurement: WristMeasurement | null;
  evaluation: FitEvaluation | null;
  summary: FitSummary | null;
  ring: RingSetup | null;
  ringKind: RingKind;
  candidates: readonly RingCandidate[];
  /** Name of a part of the worn set by id. */
  partName(partId: string): string;
  /** The last fit recompute in milliseconds, for the debug line. */
  evalMs: RefObject<number | null>;
}

/** The previous list when nothing in the new one differs: same objects, same models, same matrices. */
function stableObjects(previous: readonly WornObject[] | null, next: WornObject[]): readonly WornObject[] {
  if (!previous || previous.length !== next.length) return next;
  const same = next.every((entry, index) => {
    const before = previous[index]!;
    return before.objectId === entry.objectId && before.model === entry.model && before.matrix.equals(entry.matrix as Matrix4);
  });
  return same ? previous : next;
}

/** How long the placement must rest before the contact shadow's gaps are recomputed, in milliseconds. */
const CONTACT_SETTLE_MS = 300;

/** A value that follows `value` once it has stayed the same for `ms`: during a drag it keeps its old value. */
function useSettled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (Object.is(shown, value)) return;
    const timer = window.setTimeout(() => setShown(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms, shown]);
  return shown;
}

/** A value that follows `value`, but changes at most once in `ms`; the last change always arrives. */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (Object.is(shown, value)) return;
    const wait = Math.max(0, last.current + ms - performance.now());
    const timer = window.setTimeout(() => { last.current = performance.now(); setShown(value); }, wait);
    return () => window.clearTimeout(timer);
  }, [value, ms, shown]);
  return shown;
}

export function useWearing(options: {
  workspace: Workspace;
  wornId: string | null;
  store: FitStore;
  /** The side in the picture, as the tracker reports it, once an arm was found. */
  pictureSide: ArmSide | null;
  mirrored: boolean;
  enabled: boolean;
  source: HandSource;
  /** The latest arm sample, written by `useArmTracking`. */
  sample: RefObject<WearSample | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  badge: RefObject<AdjustBadgeHandle | null>;
  lang: Lang;
}): WearingApi {
  const { workspace, wornId, store, mirrored, enabled, source, sample, videoRef, badge, lang } = options;
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot);
  const derived = store.derived();
  const measurement = derived.measurement;

  // The worn set: the object and the objects joined to it, with their matrices into the worn object's frame.
  const previousObjects = useRef<readonly WornObject[] | null>(null);
  const objects = useMemo(() => {
    const next = stableObjects(previousObjects.current, wornId ? wornObjects(workspace, wornId) : []);
    previousObjects.current = next;
    return next;
    // `workspace.objects` and `workspace.joints` are all `wornObjects` reads; `stableObjects` keeps the identity when nothing differs.
  }, [workspace.objects, workspace.joints, wornId]);
  const parts = useMemo(() => (wornId && objects.length ? wornParts(workspace, wornId) : []), [objects, wornId]);
  const ring = useMemo(() => ringFrame(parts, snapshot.ring), [parts, snapshot.ring]);
  const kind = useMemo(() => ringKind(parts, snapshot.ring), [parts, snapshot.ring]);
  const candidates = useMemo(() => ringCandidates(parts), [parts]);

  // The true side of the worn arm: the user's choice, else the arm the tracker found, else the right arm.
  const preferred = snapshot.sidePreference === 'auto' ? null : snapshot.sidePreference;
  const side: ArmSide = preferred ?? (options.pictureSide ? trueSide(options.pictureSide, mirrored) : snapshot.side ? trueSide(snapshot.side, mirrored) : 'right');

  // The fit, at most ten times a second while the placement changes (R109).
  const placement = useThrottled(snapshot.placement, FIT_RECOMPUTE_MIN_MS);
  const evalMs = useRef<number | null>(null);
  const evaluation = useMemo<FitEvaluation | null>(() => {
    if (!measurement || !parts.length) return null;
    const started = performance.now();
    const result = evaluateFit({
      parts, choice: snapshot.ring, wrist: measurement, placement, closure: snapshot.closure, clearanceMm: snapshot.clearance.mm, sign: bodySign(side),
    });
    evalMs.current = performance.now() - started;
    return result;
  }, [parts, snapshot.ring, measurement, placement, snapshot.closure, snapshot.clearance.mm, side]);
  const summary = evaluation?.analysis.summary ?? null;
  // The contact shadow needs the gap to the skin even before a measurement: then the fit on an average wrist (never shown as a map or as numbers).
  // It is recomputed only when the placement has rested for a moment, so a drag on the main thread never pays for it.
  const restingPlacement = useSettled(snapshot.placement, CONTACT_SETTLE_MS);
  const contact = useMemo<FitEvaluation | null>(() => {
    if (evaluation || !parts.length) return evaluation;
    return evaluateFit({
      parts, choice: snapshot.ring, wrist: PLACEHOLDER_WRIST, placement: restingPlacement, closure: snapshot.closure, clearanceMm: snapshot.clearance.mm, sign: bodySign(side),
    });
  }, [evaluation, parts, snapshot.ring, restingPlacement, snapshot.closure, snapshot.clearance.mm, side]);

  const arm = useMemo(() => (measurement ? armProfileOf(measurement) : defaultArm()), [measurement]);
  const k = snapshot.calibration?.k ?? 1;
  const worn = useMemo<BodyViewWorn | null>(() => (wornId && objects.length
    ? { rootId: wornId, objects, ring: ring?.frame ?? null, placement: snapshot.placement, mirrored, k, fit: evaluation, contact, arm }
    : null), [wornId, objects, ring, snapshot.placement, mirrored, k, evaluation, contact, arm]);

  // The other hand adjusts the placement (R37 to R41): a pure machine fed from the shared tracking, with no React render per frame.
  const langRef = useRef(lang);
  langRef.current = lang;
  const mirrorRef = useRef(mirrored);
  mirrorRef.current = mirrored;
  const active = enabled && worn !== null;
  useEffect(() => {
    if (!active) { badge.current?.hide(); return; }
    const machine = new AdjustMachine();
    const readHand = (frame: Parameters<Parameters<HandSource['subscribe']>[0]>[0], current: WearSample): { hand: HandSample | null; anchor: AdjustAnchor | null } => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return { hand: null, anchor: null };
      const rect = video.getBoundingClientRect();
      const view = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      const size = { width: video.videoWidth, height: video.videoHeight };
      const wornHand = poseHand(frame, current);
      const other = frame.hands.find(candidate => candidate !== wornHand);
      const hand = other ? handSample(other, view, size) : null;
      const mmPerUnit = (current.mmPerUnit ?? PALM_WIDTH_FALLBACK_MM / current.palmWidth) * store.k();
      const toward = axesOf(current.orientation).y;
      const placementNow = store.snapshot().placement;
      // The band centre is `DEFAULT_BAND_OFFSET_MM + slide` from the wrist toward the elbow, opposite the forearm direction.
      const away = (DEFAULT_BAND_OFFSET_MM + placementNow.slideMm) / mmPerUnit;
      const unitX = current.wrist.x - toward.x * away;
      const unitY = current.wrist.y - toward.y * away;
      const centre = landmarkToClient({ x: unitX / current.sourceAspect + 0.5, y: 0.5 - unitY }, view, size);
      const length = Math.hypot(toward.x, toward.y);
      if (!(length > 1e-6)) return { hand, anchor: null };
      const coverScale = Math.max(view.width / size.width, view.height / size.height);
      return {
        hand,
        anchor: { centre, elbowAxis: { x: -toward.x / length, y: toward.y / length }, mmPerPx: mmPerUnit / (coverScale * size.height) },
      };
    };
    const show = (out: ReturnType<AdjustMachine['step']>, anchor: AdjustAnchor | null) => {
      if (!out.badge || !anchor) { if (out.phase === 'idle') badge.current?.hide(); return; }
      badge.current?.show(badgeText(langRef.current, out.badge.kind, out.badge.value), anchor.centre.x, anchor.centre.y);
    };
    // The loss window follows the latest tracking interval, which outlives a sample that has gone (R44).
    let lossMs = adjustLossMs(null);
    const offFrames = source.subscribe(frame => {
      const current = sample.current;
      if (current) lossMs = adjustLossMs(current.intervalMs);
      const { hand, anchor } = current ? readHand(frame, current) : { hand: null, anchor: null };
      const out = machine.step({ now: frame.receivedAt, hand, anchor, placement: store.snapshot().placement, lossMs });
      if (out.placement) store.setPlacement(out.placement);
      show(out, anchor);
    });
    const offTicks = source.onTick(now => {
      const out = machine.tick(now, lossMs);
      if (out.phase === 'idle') badge.current?.hide();
    });
    return () => { offFrames(); offTicks(); machine.reset(); badge.current?.hide(); };
  }, [active, source, sample, videoRef, store, badge]);

  const partName = (partId: string): string => parts.find(entry => entry.part.id === partId)?.part.name ?? partId;
  return {
    worn, wornId, side, sideKnown: preferred !== null || options.pictureSide !== null,
    preferredPictureSide: preferred ? pictureSide(preferred, mirrored) : null, measurement, evaluation, summary,
    ring, ringKind: kind, candidates, partName, evalMs,
  };
}
