import { HAND_TEXT } from '../i18n/hands';
import type { Lang } from '../../shared/i18n/lang';
import type { TrackingDelegate } from '../try-on/arm-pose';
import { BADGE_NAME_MAX, CANCEL_NOTICE_MS } from './constants';
import type { Gate } from './gate';
import type { HandStats } from './stats';
import type { GestureKind, HandState, Target } from './types';
import type { TrackerStatus } from './useHandTracking';
export type HandStatusState = 'hidden' | 'loading' | 'error' | 'slow' | 'agent' | 'exploded' | 'cancelled' | 'hint';
/**
 * The one line under the camera view while the camera and 手勢 are on.
 * Priority: loading, error, slow, (try-on: nothing, its own line shows), agent,
 * exploded, cancelled, then the hint until a hand has been seen.
 * `cancelledAt` is the time of the last cancel by tracking loss, or null. With `fistEnabled` the exploded line also says
 * that a fist can still move the whole object (requirement 94).
 */
export function handStatus(input: { tracker: TrackerStatus; gate: Gate; cancelledAt: number | null; now: number; handSeen: boolean; fistEnabled?: boolean }, lang: Lang):
  { state: HandStatusState; text: string } {
  const status = HAND_TEXT[lang].status;
  const show = (state: Exclude<HandStatusState, 'hidden'>, text: string = status[state]) => ({ state, text });
  // 'off' is the moment between the camera turning on and the worker starting.
  if (input.tracker === 'off' || input.tracker === 'loading') return show('loading');
  if (input.tracker === 'load-error' || input.tracker === 'track-error') return show('error');
  if (input.gate.reason === 'slow') return show('slow');
  if (input.gate.reason === 'try-on') return { state: 'hidden', text: '' };
  if (input.gate.reason === 'agent') return show('agent');
  if (input.gate.reason === 'exploded') return show('exploded', input.fistEnabled ? status.explodedWithFist : status.exploded);
  if (input.cancelledAt !== null && input.now - input.cancelledAt < CANCEL_NOTICE_MS) return show('cancelled');
  if (!input.handSeen) return show('hint');
  return { state: 'hidden', text: '' };
}
/** The tracking part of the `?hands=debug` line; `pinchMm` has one entry per hand in the latest frame. */
export function trackingDebugLine(input: { delegate: TrackingDelegate | null; fps: number | null; inferenceMs: number | null; hands: number; pinchMm: readonly (number | null)[]; minFps?: number; lossMs?: number | null; pinchThresholdsMm?: { engage: number; release: number } }, lang: Lang): string {
  const debug = HAND_TEXT[lang].debug;
  const number = (value: number | null) => (value === null || !Number.isFinite(value) ? '—' : value.toFixed(0));
  const parts = [
    input.delegate ?? '—',
    debug.fps({ n: number(input.fps) }),
    debug.inference({ ms: number(input.inferenceMs) }),
    debug.hands({ n: input.hands }),
  ];
  if (input.pinchMm.length > 0) parts.push(debug.pinch({ values: input.pinchMm.map(number).join(debug.separator) }));
  if (input.pinchThresholdsMm) parts.push(debug.pinchThresholds({ engage: number(input.pinchThresholdsMm.engage), release: number(input.pinchThresholdsMm.release) }));
  if (input.minFps !== undefined) parts.push(debug.minFps({ n: input.minFps }));
  if (input.lossMs != null) parts.push(debug.lossMs({ ms: input.lossMs }));
  return parts.join(' · ');
}
/** Cuts a name longer than `max` code points to its first `max` followed by 「…」. */
export function shortenName(name: string, max: number = BADGE_NAME_MAX): string {
  const characters = Array.from(name);
  return characters.length > max ? `${characters.slice(0, max).join('')}…` : name;
}
/**
 * The short badge next to a hand (requirement 16), so colour is never the only signal.
 * `target` is the settled target, or for a grab the grabbed part. `inert` marks a pinch that
 * may not act because the other hand's gesture runs. `gesture` tells the joining hand's badge (zoom, explode); `value` is the
 * explode percentage of the pull (requirement 95) or the signed angle of a rotate in degrees (requirement 98); `objectName` is the held
 * object's name; `ready` is the snap of an assemble: the joining hand's badge then reads 可以接合 instead of the held object.
 * `input` is `pinch` for a hold that a pinch started (the two-pinch join, Task 11): 捏住 instead of 握住.
 */
export function badgeText(view: { state: HandState; target: Target; gesture: GestureKind; value: number | null; objectName?: string; inert?: boolean; ready?: boolean; input?: 'pinch' | 'fist' }, lang: Lang): string {
  const badge = HAND_TEXT[lang].badge;
  const name = view.target.kind === 'empty' ? '' : shortenName(view.target.label);
  switch (view.state) {
    case 'none': return '';
    case 'hover': return name ? badge.hover({ name }) : badge.hoverIdle;
    case 'grab': return name ? badge.grab({ name }) : badge.grabIdle;
    case 'orbit': return badge.orbit;
    case 'locked': return view.inert ? badge.lockedInert : badge.locked;
    case 'join':
      if (view.gesture === 'zoom') return badge.joinZoom;
      if (view.gesture === 'explode') return view.value === null ? badge.joinExplode : badge.joinExplodeValue({ value: view.value });
      if (view.gesture === 'rotate') return view.value === null ? badge.joinRotate : badge.joinRotateValue({ value: view.value });
      return badge.join;
    case 'fist': return badge.fist;
    case 'hold':
      if (view.gesture === 'assemble' && view.ready) return badge.readyToJoin;
      return view.objectName
        ? (view.input === 'pinch' ? badge.holdPinchNamed({ name: shortenName(view.objectName) }) : badge.holdNamed({ name: shortenName(view.objectName) }))
        : view.input === 'pinch' ? badge.holdPinch : badge.hold;
    case 'tracked': return badge.tracked;
  }
}
/** The whole `?hands=debug` line: tracking numbers, the running gesture, then the controller's counters. */
export function debugLine(stats: HandStats, tracking: Parameters<typeof trackingDebugLine>[0] & { gesture: GestureKind }, lang: Lang): string {
  const debug = HAND_TEXT[lang].debug;
  const { gesture, ...rest } = tracking;
  const twoHand = Object.values(stats.twoHand).reduce((sum, count) => sum + count, 0);
  const word = (fist: boolean) => (fist ? debug.yes : debug.no);
  // The curl ratio and the fist state of both hands, for tuning the fist thresholds on a real webcam (Task 7).
  const fists = stats.hands.some(hand => hand.curl !== null)
    ? [
      debug.curl({ values: stats.hands.map(hand => (hand.curl === null ? '—' : hand.curl.toFixed(2))).join(debug.separator) }),
      debug.fist({ values: stats.hands.map(hand => word(hand.fist)).join(debug.separator) }),
    ]
    : [];
  return [
    trackingDebugLine(rest, lang),
    debug.gesture({ kind: gesture }),
    ...fists,
    debug.drags({ drags: stats.drags, commits: stats.commits, cancels: stats.cancels, losses: stats.dragLosses, longest: stats.longestDragGapMs }),
    debug.twoHand({ n: twoHand }),
    debug.inert({ n: stats.inert }),
    ...snapDebug(stats, lang),
  ].join(' · ');
}
/** The snap numbers of the two-fist join (requirement 63), once an assemble has started; nothing before that. */
function snapDebug(stats: HandStats, lang: Lang): string[] {
  if (stats.assembles === 0) return [];
  const snap = stats.snap;
  const value = (number: number | null | undefined, digits: number) => (number === null || number === undefined || !Number.isFinite(number) ? '—' : number.toFixed(digits));
  return [HAND_TEXT[lang].debug.snap({ gap: value(snap?.gapMm, 1), angle: value(snap?.angleDeg, 1), overlap: value(snap?.overlapMm2, 0), detect: value(snap?.detectMs, 1), joins: stats.joins })];
}
