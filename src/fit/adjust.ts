import type { Placement } from '../../shared/body';
import { ADJUST_DEAD_ZONE_MM, ADJUST_REACH_MM, FIT_HOLD_MS, TILT_DEG_PER_MM } from '../../shared/fit-constants';
import { fistStep, initialFistState, type FistState } from '../hands/fist';
import { OneEuroFilter2D } from '../hands/one-euro';
import { angleDelta, knobAngle } from '../hands/pair';
import { initialPinchState, pinchStep, type PinchState } from '../hands/pinch';
import type { HandSample, Point } from '../hands/types';
import { clampPlacement } from './placement';

/**
 * Adjusting the worn object with the other hand (body fit design 8.4; R37 to R41). A pure state machine: it reads the other
 * hand's pinch and fist like the hand controller does (`pinchStep`, `fistStep`, the One Euro cursor) and turns them into a new
 * placement and a badge text. It never reads the worn hand, and nothing here moves the anchor.
 *
 * - A pinch that starts within `ADJUST_REACH_MM` of the worn object grabs it. The first `ADJUST_DEAD_ZONE_MM` of drag pick the
 *   direction: along the forearm slides the object (one millimetre per millimetre, at the wrist's scale), across it tilts it by
 *   `TILT_DEG_PER_MM` degrees per millimetre. One drag is one or the other.
 * - A fist twisted like a knob turns the object about the forearm, one degree per degree of twist; a clockwise twist on the
 *   screen (the way `knobAngle` counts) is a positive roll.
 * - Releasing keeps the value. A hand missing for longer than the loss window ends the drag and keeps the value too. The page
 *   passes `adjustLossMs` as that window, the same as the hold of the worn object (R44), so a brief stall of the tracking on a
 *   slow machine neither ends the drag nor makes a new pinch add a jump (reviewer decision, body-fit requirements item 30).
 */

/** The loss window of a drag: `FIT_HOLD_MS`, or two tracking intervals when they are longer (the hold of R44). */
export const adjustLossMs = (intervalMs: number | null): number => Math.max(FIT_HOLD_MS, 2 * (intervalMs ?? 0));

/** Where the worn object is on the screen, in client pixels. */
export interface AdjustAnchor {
  /** The centre of the worn object. */
  centre: Point;
  /** Unit vector on the screen from the wrist toward the elbow: the direction in which the position grows. */
  elbowAxis: Point;
  /** Millimetres per client pixel at the wrist. */
  mmPerPx: number;
}

export interface AdjustInput {
  now: number;
  /** The other hand in client pixels, or null when it is not seen. */
  hand: HandSample | null;
  /** The worn object, or null while the worn hand is not tracked. */
  anchor: AdjustAnchor | null;
  /** The placement now, as the panel shows it. */
  placement: Placement;
  /** How long a missing hand keeps the drag, for this frame; the machine's `lossMs` (or the pinch module's default) when absent. */
  lossMs?: number;
}

export type AdjustPhase = 'idle' | 'armed' | 'slide' | 'tilt' | 'roll';
export interface AdjustBadge { kind: 'slide' | 'tilt' | 'roll'; value: number }

export interface AdjustOutput {
  /** The new placement, or null when this step changed nothing. */
  placement: Placement | null;
  /** The badge to show next to the object, or null when nothing is being adjusted. */
  badge: AdjustBadge | null;
  phase: AdjustPhase;
}

interface Drag {
  start: Point;
  startPlacement: Placement;
  mode: 'armed' | 'slide' | 'tilt';
}

interface Knob {
  lastAngle: number;
  accumulated: number;
  startRoll: number;
}

const IDLE: AdjustOutput = { placement: null, badge: null, phase: 'idle' };
const round = (value: number, digits = 2) => { const f = 10 ** digits; return Math.round(value * f) / f + 0; };

export class AdjustMachine {
  private pinch: PinchState = initialPinchState();
  private fist: FistState = initialFistState();
  private cursorFilter = new OneEuroFilter2D();
  private palmFilter = new OneEuroFilter2D();
  private drag: Drag | null = null;
  private knob: Knob | null = null;

  constructor(private readonly options: { lossMs?: number } = {}) {}

  /** True while a drag or a knob twist runs. */
  get active(): boolean { return this.drag !== null || this.knob !== null; }

  reset(): void {
    this.pinch = initialPinchState();
    this.fist = initialFistState();
    this.cursorFilter.reset();
    this.palmFilter.reset();
    this.drag = null;
    this.knob = null;
  }

  /** The passing of time between two tracking frames: a hand missing for too long ends the drag. */
  tick(now: number, lossMs: number | undefined = this.options.lossMs): AdjustOutput {
    const pinch = pinchStep(this.pinch, { kind: 'tick' }, now, lossMs);
    this.pinch = pinch.state;
    const fist = fistStep(this.fist, { kind: 'tick' }, now, lossMs);
    this.fist = fist.state;
    this.finish(pinch.events.some(event => event.type === 'lost' || event.type === 'release'), fist.events.some(event => event.type === 'fist-lost' || event.type === 'fist-release'));
    return phaseOf(this.drag, this.knob);
  }

  /** One tracking frame. */
  step(input: AdjustInput): AdjustOutput {
    const { now, hand, anchor } = input;
    const lossMs = input.lossMs ?? this.options.lossMs;
    let pinchEvents: ReturnType<typeof pinchStep>['events'] = [];
    let fistEvents: ReturnType<typeof fistStep>['events'] = [];
    let cursor: Point | null = null;
    if (!hand || !anchor) {
      const pinch = pinchStep(this.pinch, { kind: 'none' }, now, lossMs);
      this.pinch = pinch.state;
      pinchEvents = pinch.events;
      const fist = fistStep(this.fist, { kind: 'none' }, now, lossMs);
      this.fist = fist.state;
      fistEvents = fist.events;
      if (!hand) { this.cursorFilter.reset(); this.palmFilter.reset(); }
    } else {
      cursor = this.cursorFilter.filter(hand.cursor, now);
      const palm = this.palmFilter.filter(hand.palm, now);
      const pinch = pinchStep(this.pinch, { kind: 'hand', cursor, pinchM: hand.pinchM }, now, lossMs);
      this.pinch = pinch.state;
      pinchEvents = pinch.events;
      const fist = fistStep(this.fist, { kind: 'hand', palm, curl: hand.curl ?? null, pinchMoved: this.pinch.moved }, now, lossMs);
      this.fist = fist.state;
      fistEvents = fist.events;
    }

    const pinchEnded = pinchEvents.some(event => event.type === 'lost' || event.type === 'release');
    const fistEnded = fistEvents.some(event => event.type === 'fist-lost' || event.type === 'fist-release');
    this.finish(pinchEnded, fistEnded);

    if (hand && anchor && cursor) {
      for (const event of pinchEvents) {
        if (event.type !== 'engage') continue;
        const reach = Math.hypot(event.point.x - anchor.centre.x, event.point.y - anchor.centre.y) * anchor.mmPerPx;
        if (reach <= ADJUST_REACH_MM) this.drag = { start: event.point, startPlacement: input.placement, mode: 'armed' };
        else { /* a pinch away from the object is ignored */ }
      }
      for (const event of fistEvents) {
        if (event.type !== 'fist-engage') continue;
        const angle = knobAngle(hand.points);
        if (angle !== null && !this.drag) this.knob = { lastAngle: angle, accumulated: 0, startRoll: input.placement.rollDeg };
      }
    }

    if (this.drag && hand && anchor && cursor) return this.dragOutput(this.drag, cursor, anchor, input.placement);
    if (this.knob && hand) return this.knobOutput(this.knob, hand, input.placement);
    return IDLE;
  }

  private finish(pinchEnded: boolean, fistEnded: boolean): void {
    if (pinchEnded) this.drag = null;
    if (fistEnded) this.knob = null;
  }

  private dragOutput(drag: Drag, cursor: Point, anchor: AdjustAnchor, placement: Placement): AdjustOutput {
    const dx = cursor.x - drag.start.x;
    const dy = cursor.y - drag.start.y;
    const along = (dx * anchor.elbowAxis.x + dy * anchor.elbowAxis.y) * anchor.mmPerPx;
    const across = (dx * -anchor.elbowAxis.y + dy * anchor.elbowAxis.x) * anchor.mmPerPx;
    if (drag.mode === 'armed') {
      if (Math.hypot(along, across) < ADJUST_DEAD_ZONE_MM) return { placement: null, badge: null, phase: 'armed' };
      drag.mode = Math.abs(along) >= Math.abs(across) ? 'slide' : 'tilt';
    }
    if (drag.mode === 'slide') {
      const next = clampPlacement({ ...placement, slideMm: drag.startPlacement.slideMm + along });
      return { placement: next.slideMm === placement.slideMm ? null : next, badge: { kind: 'slide', value: round(next.slideMm - drag.startPlacement.slideMm, 1) }, phase: 'slide' };
    }
    const next = clampPlacement({ ...placement, tiltDeg: drag.startPlacement.tiltDeg + across * TILT_DEG_PER_MM });
    return { placement: next.tiltDeg === placement.tiltDeg ? null : next, badge: { kind: 'tilt', value: round(next.tiltDeg - drag.startPlacement.tiltDeg, 1) }, phase: 'tilt' };
  }

  private knobOutput(knob: Knob, hand: HandSample, placement: Placement): AdjustOutput {
    const angle = knobAngle(hand.points);
    if (angle !== null) {
      knob.accumulated += angleDelta(knob.lastAngle, angle);
      knob.lastAngle = angle;
    }
    const next = clampPlacement({ ...placement, rollDeg: knob.startRoll + knob.accumulated });
    return { placement: next.rollDeg === placement.rollDeg ? null : next, badge: { kind: 'roll', value: round(knob.accumulated, 1) }, phase: 'roll' };
  }
}

/** The output of a tick: no new value, and the badge of whatever still runs is left to the next frame. */
function phaseOf(drag: Drag | null, knob: Knob | null): AdjustOutput {
  return { placement: null, badge: null, phase: knob ? 'roll' : drag ? (drag.mode === 'armed' ? 'armed' : drag.mode) : 'idle' };
}
