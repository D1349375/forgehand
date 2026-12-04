import {
  EXPLODE_DEAD_ZONE_PX, EXPLODE_FULL_FRACTION, FIST_ENABLED, FIST_ENGAGE_RATIO, HAND_LOST_MS, ON_TRACKING_LOSS, PINCH_ENGAGE_M, ROTATE_DEAD_ZONE_DEG, TRACKING_LOSS_MS,
  TWO_HAND_MIN_SPAN_PX, ZOOM_DEAD_ZONE_PX,
} from './constants';
import { decideFist, decidePinch } from './decide';
import { explodeAmount, zoomRatio } from './drag';
import { fistStep, initialFistState, type FistEvent, type FistState } from './fist';
import { fistAllowed, type Gate } from './gate';
import { joinGesture, type JoinContext, type JoinRule, type OwnerGesture, type TwoHandGesture } from './join';
import { OneEuroFilter2D } from './one-euro';
import { angleDelta, beyondDeadZone, knobAngle, pairAngle, pairSpan } from './pair';
import { initialPinchState, pinchStep, type PinchEvent, type PinchInput, type PinchState } from './pinch';
import { assignHands, dedupeHands } from './slots';
import {
  createStats, recordAssemble, recordCancel, recordCommit, recordDrag, recordDragGap, recordDragLoss, recordHand, recordInert, recordJoin, recordJoined,
  recordSnap, type HandStats,
} from './stats';
import { initialSettleState, settleStep, type SettleState } from './targets';
import type { Lang } from '../../shared/i18n/lang';
import { badgeText } from './text';
import {
  EMPTY_TARGET, targetKey, type GestureKind, type HandSample, type HandSlot, type HandState, type HandView, type OverlayFrame, type Point, type Target,
  type Vector,
} from './types';

/** What the controller needs from the scene and the app. */
export interface HandPort {
  /** The target under a client point: on-screen targets first, then the scene. */
  pick(point: Point): Target;
  /** Select one part, as a plain click does (making its object active when it is not). */
  select(objectId: string, partId: string): void;
  beginGrab(objectId: string, partId: string, hit: Vector): GrabSession | null;
  beginOrbit(): OrbitSession | null;
  press(id: string): void;
  /** Task 7: make an object active before a fist holds it (App's `activateObject`; a no-op for the active object). */
  activate?(objectId: string): void;
  /** Task 7: start moving a whole object by hand; null when the scene refuses. */
  beginHold?(objectId: string, hit: Vector): HoldSession | null;
  /** Task 7: the active object's explode amount (0..1), read when a pinch joins a hold. */
  explodeAmount?(): number;
  /** Task 7: set the explode amount (0..1), as the 爆炸圖 slider does. */
  setExplode?(amount: number): void;
  /** Task 7: height of the camera view in client pixels, the scale of the explode pull (requirement 93). Without it a pull changes nothing. */
  viewportHeight?(): number;
  /**
   * assembly-joints Task 6: the second fist holds another object while `owner` (the first fist's hold) runs; both holds move their
   * assemblies and the scene looks for a join. Null when the scene refuses; the fist is then inert. Without it there is no assemble.
   */
  beginAssemble?(owner: HoldSession, objectId: string, hit: Vector): AssembleSession | null;
  /** assembly-joints Task 6: whether two objects are already connected through joints (a fist on one of them cannot join them). */
  sameAssembly?(a: string, b: string): boolean;
}

/** What one frame of snap detection found (requirement 63): the best pair within the engage limits, and the time it took. */
export interface AssemblePreview {
  /** The snap is ready: the faces glow, the joining object shows at its aligned pose, and releasing creates a joint. */
  ready: boolean;
  metrics: { gapMm: number; angleDeg: number; overlapMm2: number } | null;
  detectMs: number;
}

/**
 * Two holds moving two assemblies at once (assembly-joints design 10.3). The controller passes both palm offsets every frame; the
 * owner is not frozen. `preview` returns null when the scene says the session is no longer valid. `commit(true)` creates a joint when
 * the snap is ready and otherwise commits the moves; `commit(false)` never creates a joint. Both end the session.
 */
export interface AssembleSession {
  preview(ownerOffset: Point, joinerOffset: Point, now: number): AssemblePreview | null;
  commit(allowJoin: boolean): void;
  cancel(): void;
}

/** Moving a whole object by hand (Task 7): the same shape as a part grab, committed through the object's transform. */
export interface HoldSession {
  /** Shows the object moved by the palm offset since the last re-base; false means the session is no longer valid. */
  preview(offset: Point): boolean;
  /** The current preview becomes the start of the next offsets. */
  rebase(): void;
  commit(): void;
  cancel(): void;
}

export interface GrabSession {
  /** Shows the part moved by the cursor offset since the last re-base; false means the session is no longer valid. */
  preview(offset: Point): boolean;
  /** The current preview becomes the start of the next offsets (and the start of the next rotation). */
  rebase(): void;
  /**
   * Two-hand rotate (requirement 96): shows the part turned by `angleDeg` about the view axis, from its rotation when the turn began
   * (the session start, or the last re-base); 0 shows that rotation. False means the session is no longer valid. Without it a part cannot be turned.
   */
  rotate?(angleDeg: number): boolean;
  commit(): void;
  cancel(): void;
}

export interface OrbitSession {
  preview(offset: Point): void;
  rebase(): void;
  /**
   * Two-hand zoom (requirement 87): the camera's distance to the orbit target becomes its distance when the zoom began,
   * times `ratio`, within the distance limits. The viewing direction does not change.
   */
  zoom?(ratio: number): void;
  end(): void;
}

/** Why a running gesture was cancelled. A cancel the caller asked for (`reset`) does not report. */
export type CancelReason = 'loss' | 'gate' | 'external';

type Blocked = null | 'inert' | 'passive';

interface Track {
  cursorFilter: OneEuroFilter2D;
  palmFilter: OneEuroFilter2D;
  pinch: PinchState;
  settle: SettleState;
  /** Filtered cursor and palm centre of the latest hand frame. */
  cursor: Point;
  palm: Point;
  points: readonly Point[];
  pinchM: number | null;
  /** Curl ratio of the latest hand frame (null without a hand or world landmarks). */
  curl: number | null;
  fist: FistState;
}

interface Joiner {
  slot: HandSlot;
  gesture: TwoHandGesture;
  /** What the joining hand did: a pinch, or (when a rule allows it) a fist. */
  input: 'pinch' | 'fist';
  target: Target;
  startSpan: number;
  span: number;
  /** The pair angle at the previous frame, for `angleDelta`. */
  lastAngle: number;
  /** Degrees accumulated since the joiner engaged. */
  angle: number;
  /** The pair angle when the joiner engaged: where the arc of a rotate starts. */
  startAngle: number;
  /** The rotation last sent to the grab session: `angle` less the dead zone (zero until the hands leave it). */
  rotated: number;
  /** The explode amount when the joiner engaged (zero for the other gestures). */
  startValue: number;
  /** The zoom ratio last sent to the orbit session (1 until the hands leave the dead zone). */
  zoom: number;
  /** The explode amount last sent to the port, rounded to 0.01 (Task 7). */
  explode: number;
  /** The assemble session of a two-fist join (assembly-joints Task 6); null for every other gesture. */
  assemble: AssembleSession | null;
  /** Where the joining fist's palm was when it engaged: its offsets are measured from here. */
  ref: Point;
  /** The latest preview said the snap is ready. */
  ready: boolean;
  /** Where the joining fist's palm was at the last frame that moved the assemble: a resume after a freeze measures from it. */
  applied: Point | null;
}

interface Session {
  owner: HandSlot;
  kind: OwnerGesture;
  /**
   * What the owner's hand does: a pinch (a grab, an orbit, a press, and a hold that came from a grab in a two-pinch join) or a fist
   * (a hold). It picks the owner's point (cursor or palm centre), the "moved" flag and the opening rule, so a hold can be either.
   */
  input: 'pinch' | 'fist';
  /** The scene's session; null for a press. */
  scene: GrabSession | HoldSession | OrbitSession | null;
  pressId?: string;
  /** The target at engage, for the badge. */
  target: Target;
  /** The owner's point the offsets are measured from: the engage point, or the point at the last re-base. */
  ref: Point;
  moved: boolean;
  /** A two-hand rotate turned the grabbed part (even if it has been turned back): the owner's release commits although it never moved. */
  turned: boolean;
  /** When the owner's hand first went missing during this session. */
  missingSince: number | null;
  joiner: Joiner | null;
  /**
   * A hand of the gesture has started to open (a pinch above PINCH_ENGAGE_M, a fist above FIST_ENGAGE_RATIO) and has not been released
   * yet: no hand movement reaches the scene, so the preview stays where it was and the confirmed release commits it (requirement 101).
   */
  frozen: boolean;
  /** Where the owner was at the last frame that moved an assemble; null until then. Used only to resume an assemble after a freeze. */
  applied: Point | null;
}

/** What a running two-hand gesture has measured; the P1 tasks turn it into zoom, explode and rotate. */
export interface TwoHandMeasure {
  gesture: TwoHandGesture;
  startSpan: number;
  span: number;
  /** Accumulated degrees; held while the hands are closer than `TWO_HAND_MIN_SPAN_PX`. */
  angle: number;
  startValue: number;
}

const OTHER: Record<HandSlot, HandSlot> = { 0: 1, 1: 0 };

function newTrack(now: number): Track {
  return {
    cursorFilter: new OneEuroFilter2D(),
    palmFilter: new OneEuroFilter2D(),
    pinch: initialPinchState(),
    settle: initialSettleState(now),
    cursor: { x: 0, y: 0 },
    palm: { x: 0, y: 0 },
    points: [],
    pinchM: null,
    curl: null,
    fist: initialFistState(),
  };
}

/** Sessions that move something in the scene and end with a commit or a cancel. */
const isEditing = (kind: OwnerGesture): boolean => kind === 'grab' || kind === 'hold';

/**
 * The gesture core for one or two hands (design §5.5), with no DOM and no scene (only Three.js math, through `drag.ts`). It turns hand
 * samples into calls on a port. At most one gesture runs; the first hand to engage owns it, and the
 * other hand can only join through the join rule, otherwise its pinch is inert until released.
 */
export class HandController {
  readonly stats: HandStats = createStats();
  onCancelled?: (reason: CancelReason) => void;

  private readonly join: JoinRule;
  /** Replaces HAND_LOST_MS and TRACKING_LOSS_MS when set (`?hands-loss-ms`). */
  private readonly lossMs: number | null;
  /** `false`: no fist state is computed and the pinch works exactly as without fists (requirement 89). */
  private readonly fistEnabled: boolean;
  private tracks: [Track, Track] = [newTrack(0), newTrack(0)];
  private session: Session | null = null;
  /** A pinch that owns nothing: it may not act until it is released. `inert`: because another hand's gesture runs. */
  private blocked: [Blocked, Blocked] = [null, null];
  private gate: Gate = { level: 'full', reason: null };
  private objectCount = 0;
  /** The language of the badge text (english-ui R40). Switched by `setLang`; the next frame's badges use it. */
  private lang: Lang;
  private signature = '';
  /** Whether each slot had a hand in the latest frame. */
  private present: [boolean, boolean] = [false, false];

  constructor(private readonly port: HandPort, options: { join?: JoinRule; lossMs?: number | null; fistEnabled?: boolean; lang?: Lang } = {}) {
    this.join = options.join ?? joinGesture;
    this.lossMs = options.lossMs ?? null;
    this.fistEnabled = options.fistEnabled ?? FIST_ENABLED;
    this.lang = options.lang ?? 'zh-TW';
  }

  /** Switches the badge language (english-ui R40). Called by `useHandControl` when the UI language changes. */
  setLang(lang: Lang): void {
    this.lang = lang;
  }

  /** The running two-hand gesture's measurements, or null. */
  get twoHand(): TwoHandMeasure | null {
    const joiner = this.session?.joiner;
    return joiner ? { gesture: joiner.gesture, startSpan: joiner.startSpan, span: joiner.span, angle: joiner.angle, startValue: joiner.startValue } : null;
  }

  setObjectCount(count: number): void {
    this.objectCount = count;
  }

  setGate(gate: Gate): void {
    this.gate = { level: gate.level, reason: gate.reason };
    const session = this.session;
    if (!session) return;
    const joinerSlot = session.joiner?.slot ?? null;
    // A grab needs full control, and so does a hold that a pinch started; a fist hold needs the fist to be allowed (full control, or the
    // exploded view); the rest stop only when off.
    const endsAll = session.kind === 'grab' || (session.kind === 'hold' && session.input === 'pinch')
      ? gate.level !== 'full' : session.kind === 'hold' ? !fistAllowed(gate) : gate.level === 'off';
    if (endsAll) {
      if (isEditing(session.kind)) {
        this.cancelSession('gate');
      } else {
        this.finishQuietly();
      }
      this.blocked[session.owner] = 'passive';
      if (joinerSlot !== null) this.blocked[joinerSlot] = 'passive';
      return;
    }
    const joiner = session.joiner;
    if (joiner && this.join(this.ruleOwner(session), { kind: joiner.input, target: joiner.target }, this.gate, this.contextOf(session)) !== joiner.gesture) {
      if (joiner.assemble) {
        // A gate change away from full control cancels an assemble: both objects go back (requirement 62).
        this.cancelSession('gate');
        this.blocked[session.owner] = 'passive';
        this.blocked[joiner.slot] = 'passive';
        return;
      }
      this.leaveJoiner();
      this.blocked[joiner.slot] = 'passive';
    }
  }

  /**
   * The owner as the join rule knows it: a hold that a pinch started (the two-pinch join) is still the `grab` that the rule's
   * `assemble` row was given, so a gate change asks the same question again and gets the same answer at full control.
   */
  private ruleOwner(session: Session): OwnerGesture {
    return session.kind === 'hold' && session.input === 'pinch' ? 'grab' : session.kind;
  }

  /** What the join rule may ask about the running gesture: the held or grabbed object, and whether two objects are one assembly. */
  private contextOf(session: Session): JoinContext {
    return {
      ownerObjectId: (session.kind === 'hold' || session.kind === 'grab') && session.target.kind === 'part' ? session.target.objectId : null,
      sameAssembly: (a, b) => this.port.sameAssembly?.(a, b) ?? a === b,
    };
  }

  /** Cancel and forget: 手勢 off, camera off, page hidden. Does not report through `onCancelled`. */
  reset(): void {
    const session = this.session;
    if (session?.scene) {
      if (isEditing(session.kind)) {
        this.cancelScene(session);
        recordCancel(this.stats);
      } else {
        (session.scene as OrbitSession).end();
      }
    }
    this.session = null;
    this.blocked = [null, null];
    this.tracks = [newTrack(0), newTrack(0)];
    this.present = [false, false];
    this.signature = '';
  }

  /** One tracking frame: the hands found in it (any number), at time `now` in ms. */
  frame(samples: readonly HandSample[], now: number): OverlayFrame {
    const hands = dedupeHands(samples);
    const slots = this.tracks.map(track => this.trackedPalm(track, now));
    const assigned = assignHands(slots, hands);
    const events: PinchEvent[][] = [[], []];
    const fistEvents: FistEvent[][] = [[], []];
    for (const slot of [0, 1] as const) {
      const track = this.tracks[slot];
      const index = assigned[slot];
      const sample = index === null || index === undefined ? null : hands[index] ?? null;
      this.present[slot] = sample !== null;
      if (!sample) {
        const step = pinchStep(track.pinch, { kind: 'none' }, now, this.lossMs ?? undefined);
        track.pinch = step.state;
        events[slot] = step.events;
        track.pinchM = null;
        track.curl = null;
        if (this.fistEnabled) fistEvents[slot] = this.stepFist(track, { kind: 'none' }, now);
        continue;
      }
      if (this.expired(track, now)) this.forget(track, now);
      track.cursor = track.cursorFilter.filter(sample.cursor, now);
      track.palm = track.palmFilter.filter(sample.palm, now);
      track.points = sample.points;
      track.pinchM = sample.pinchM;
      track.curl = sample.curl ?? null;
      if (!track.pinch.engaged) track.settle = settleStep(track.settle, this.port.pick(track.cursor), now);
      // A pinch that is part of a two-hand gesture (or was made while another hand's gesture runs) keeps being a pinch: the curl ratio
      // of its hand is ignored, so it neither turns into a fist nor loses its distance, and it ends by release, loss or gate (Task 12).
      const keepsPinch = this.fistEnabled && this.keepsPinch(slot);
      // A fist-like frame never counts toward a pinch (requirement 90), and neither does a frame while a fist is engaged
      // (the fingers pass the engage ratio on the way open).
      const fistLike = this.fistEnabled && !keepsPinch && track.curl !== null && (track.curl < FIST_ENGAGE_RATIO || track.fist.engaged);
      // The pinch midpoint drifts while the fingers curl into a fist, so a fist-like frame leaves the dead zone of an engaged pinch
      // alone: the cursor stays where the pinch engaged, and a pinch that had not moved can still give way to the fist.
      // The same holds while the fingers open: the cursor drift of the opening hand must not turn a tap into a drag (requirement 101).
      const opening = this.isOpening(track, 'pinch');
      const cursor = (fistLike || opening) && track.pinch.engaged && track.pinch.engagePoint ? track.pinch.engagePoint : track.cursor;
      const input: PinchInput = { kind: 'hand', cursor, pinchM: fistLike ? null : sample.pinchM };
      const step = pinchStep(track.pinch, input, now, this.lossMs ?? undefined);
      track.pinch = step.state;
      events[slot] = step.events;
      if (this.fistEnabled) {
        // An opening fist keeps its palm where the fist engaged, so a fist that never moved cannot start to move while the fingers open.
        const palm = this.isOpening(track, 'fist') && track.fist.engagePalm ? track.fist.engagePalm : track.palm;
        // A hand that keeps its pinch reports no curl ratio to the fist machine, so its streak never builds (the debug numbers still show it).
        fistEvents[slot] = this.stepFist(track, { kind: 'hand', palm, curl: keepsPinch ? null : track.curl, pinchMoved: track.pinch.engaged && track.pinch.moved }, now);
      }
    }
    for (const slot of [0, 1] as const) {
      this.handleEvents(slot, events[slot], now);
      this.handleFistEvents(slot, fistEvents[slot], now);
    }
    this.follow(now);
    return this.build(now);
  }

  /** Time passing without a tracking frame: applies time-outs. Returns null when what the overlay shows has not changed. */
  tick(now: number): OverlayFrame | null {
    for (const slot of [0, 1] as const) {
      const track = this.tracks[slot];
      const step = pinchStep(track.pinch, { kind: 'tick' }, now, this.lossMs ?? undefined);
      track.pinch = step.state;
      this.handleEvents(slot, step.events, now);
      if (this.fistEnabled) this.handleFistEvents(slot, this.stepFist(track, { kind: 'tick' }, now), now);
    }
    const frame = this.build(now, false);
    const signature = this.signatureOf(frame);
    if (signature === this.signature) return null;
    this.signature = signature;
    return frame;
  }

  // ---- hand frames -------------------------------------------------------------------------------------------------

  private trackedPalm(track: Track, now: number): Point | null {
    return track.pinch.handSeenAt === null || this.expired(track, now) ? null : track.palm;
  }

  private expired(track: Track, now: number): boolean {
    const seen = track.pinch.handSeenAt;
    return seen !== null && now - seen >= (this.lossMs ?? (track.pinch.engaged ? TRACKING_LOSS_MS : HAND_LOST_MS));
  }

  /**
   * Task 12: whether this hand's engaged pinch must stay a pinch. It does while a two-hand gesture runs and the pinch is part of it
   * (the owner's pinch once a joiner has come, or the joining pinch), and while another hand's gesture runs and this pinch was made
   * after it (a joiner, or a pinch that nothing joins). A fist that starts without an engaged pinch is not affected, and neither is a
   * single hand: its unmoved pinch can still close into a fist (requirement 90).
   */
  private keepsPinch(slot: HandSlot): boolean {
    const session = this.session;
    if (!session || !this.tracks[slot].pinch.engaged) return false;
    if (session.owner === slot) return session.input === 'pinch' && session.joiner !== null;
    return true;
  }

  private stepFist(track: Track, input: Parameters<typeof fistStep>[1], now: number): FistEvent[] {
    const step = fistStep(track.fist, input, now, this.lossMs ?? undefined);
    track.fist = step.state;
    return step.events;
  }

  private forget(track: Track, now: number): void {
    track.cursorFilter.reset();
    track.palmFilter.reset();
    track.settle = initialSettleState(now);
  }

  // ---- events --------------------------------------------------------------------------------------------------------

  private handleEvents(slot: HandSlot, events: readonly PinchEvent[], now: number): void {
    for (const event of events) {
      switch (event.type) {
        case 'found': break;
        case 'lost': this.onLost(slot, event.engaged, now); break;
        case 'engage': this.onEngage(slot); break;
        case 'drag-start': this.onDragStart(slot); break;
        case 'release': this.onRelease(slot, event.tap); break;
      }
    }
  }

  private onEngage(slot: HandSlot): void {
    const track = this.tracks[slot];
    const settled = track.settle.settled;
    const session = this.session;
    if (!session) {
      const action = decidePinch(settled, { objectCount: this.objectCount, gate: this.gate });
      switch (action.kind) {
        case 'none':
          this.blocked[slot] = 'passive';
          return;
        case 'press':
          this.session = { owner: slot, kind: 'press', input: 'pinch', scene: null, pressId: action.id, target: settled, ref: track.cursor, moved: false, turned: false, missingSince: null, joiner: null, frozen: false, applied: null };
          return;
        case 'grab': {
          this.port.select(action.objectId, action.partId);
          const scene = this.port.beginGrab(action.objectId, action.partId, action.hit);
          if (!scene) {
            this.blocked[slot] = 'passive';
            return;
          }
          this.session = { owner: slot, kind: 'grab', input: 'pinch', scene, target: settled, ref: track.cursor, moved: false, turned: false, missingSince: null, joiner: null, frozen: false, applied: null };
          return;
        }
        case 'orbit': {
          const scene = this.port.beginOrbit();
          if (!scene) {
            this.blocked[slot] = 'passive';
            return;
          }
          this.session = { owner: slot, kind: 'orbit', input: 'pinch', scene, target: EMPTY_TARGET, ref: track.cursor, moved: false, turned: false, missingSince: null, joiner: null, frozen: false, applied: null };
          return;
        }
      }
    }
    if (session.owner !== slot && !session.joiner) {
      const gesture = this.join(this.ruleOwner(session), { kind: 'pinch', target: settled }, this.gate, this.contextOf(session));
      // A port without holds or assembles cannot join: the pinch is inert, as a fist is.
      const canAssemble = session.kind === 'grab' && session.target.kind === 'part' && settled.kind === 'part' && !!this.port.beginHold && !!this.port.beginAssemble;
      if (gesture === 'assemble' && canAssemble) {
        // The two-pinch join: the part grab gives way to two holds. If the scene refuses, the gesture is over (nothing to put back).
        if (!this.startPinchAssemble(session, slot, settled)) this.abandonPinchAssemble(session, slot);
        return;
      }
      if (gesture && gesture !== 'assemble') {
        this.startJoiner(session, slot, gesture, 'pinch', settled);
        return;
      }
    }
    this.blocked[slot] = 'inert';
    recordInert(this.stats);
  }

  /**
   * The two-pinch join (requirements 108-111): the owner's part grab is cancelled (the part goes back, nothing is committed, and the
   * switch is neither counted as a cancel nor reported), then both hands hold whole objects, A's assembly from the owner's cursor and B's
   * from the joiner's, each measured from where its hand is now, so nothing jumps. False when the scene refuses; the grab is gone then.
   */
  private startPinchAssemble(session: Session, slot: HandSlot, target: Extract<Target, { kind: 'part' }>): boolean {
    const held = session.target;
    if (held.kind !== 'part') return false;
    (session.scene as GrabSession).cancel();
    const hold = this.port.beginHold?.(held.objectId, held.hit) ?? null;
    if (!hold) return false;
    const assemble = this.port.beginAssemble?.(hold, target.objectId, target.hit) ?? null;
    if (!assemble) {
      hold.cancel();
      return false;
    }
    session.kind = 'hold';
    session.scene = hold;
    session.ref = { ...this.tracks[session.owner].cursor };
    session.moved = false;
    session.turned = false;
    session.frozen = false;
    session.applied = null;
    this.startJoiner(session, slot, 'assemble', 'pinch', target);
    session.joiner!.assemble = assemble;
    recordAssemble(this.stats);
    return true;
  }

  /** The scene refused the two holds after the grab was cancelled: the session ends and both pinches stay inert until they open. */
  private abandonPinchAssemble(session: Session, slot: HandSlot): void {
    this.session = null;
    this.blocked[session.owner] = 'passive';
    this.blocked[slot] = 'inert';
    recordInert(this.stats);
  }

  /** The other hand joins the owner's gesture: its span, angle and starting value are measured from the owner's point. */
  private startJoiner(session: Session, slot: HandSlot, gesture: TwoHandGesture, input: 'pinch' | 'fist', target: Target): void {
    const owner = this.ownerPoint(session);
    const joinerPoint = input === 'fist' ? this.tracks[slot].palm : this.tracks[slot].cursor;
    const startValue = gesture === 'explode' ? Math.min(1, Math.max(0, this.port.explodeAmount?.() ?? 0)) : 0;
    // A fist that turns a part like a knob reads its own angle; every other two-hand gesture reads the line between the hands.
    const angle = input === 'fist' && gesture === 'rotate' ? knobAngle(this.tracks[slot].points) ?? 0 : pairAngle(owner, joinerPoint);
    session.joiner = {
      slot, gesture, input, target,
      startSpan: pairSpan(owner, joinerPoint), span: pairSpan(owner, joinerPoint),
      lastAngle: angle, angle: 0, startAngle: angle, rotated: 0,
      startValue, zoom: 1, explode: Math.round(startValue * 100) / 100,
      assemble: null, ref: { ...joinerPoint }, ready: false, applied: null,
    };
    recordJoin(this.stats, gesture);
  }

  /** The angle a rotate joiner is measured by: the twist of its own hand for a fist (the knob), else the line from the owner to the joiner. */
  private joinerAngle(session: Session, joiner: Joiner): number {
    if (joiner.input === 'fist' && joiner.gesture === 'rotate') return knobAngle(this.tracks[joiner.slot].points) ?? joiner.lastAngle;
    return pairAngle(this.ownerPoint(session), this.joinerPoint(joiner));
  }

  /** The point a gesture's owner is measured at: the palm centre of a fist, the cursor of a pinch. */
  private ownerPoint(session: Session): Point {
    const track = this.tracks[session.owner];
    return session.input === 'fist' ? track.palm : track.cursor;
  }

  /** The joining hand's point, by what it did. */
  private joinerPoint(joiner: Joiner): Point {
    const track = this.tracks[joiner.slot];
    return joiner.input === 'fist' ? track.palm : track.cursor;
  }

  private onDragStart(slot: HandSlot): void {
    const session = this.session;
    if (!session || session.owner !== slot) return;
    session.moved = true;
    if (session.kind === 'grab') recordDrag(this.stats);
  }

  /** An assemble that a pinch of this hand holds (the two-pinch join): the session has the assemble joiner and `slot` is one of its hands, by a pinch. */
  private pinchAssembles(session: Session | null, slot: HandSlot): boolean {
    const joiner = session?.joiner;
    if (!session || !joiner?.assemble) return false;
    return (session.owner === slot && session.input === 'pinch') || (joiner.slot === slot && joiner.input === 'pinch');
  }

  private onRelease(slot: HandSlot, tap: boolean): void {
    const session = this.session;
    if (this.pinchAssembles(session, slot)) {
      // Either pinch opening ends the assemble for both hands, as either fist does (requirement 110); the other pinch is inert until it opens.
      this.commitSession(true);
    } else if (session && session.owner === slot) {
      this.finishOnRelease(session, tap);
    } else if (session?.joiner?.slot === slot) {
      this.leaveJoiner();
    }
    this.blocked[slot] = null;
  }

  private onLost(slot: HandSlot, engaged: boolean, now: number): void {
    const track = this.tracks[slot];
    this.forget(track, now);
    this.blocked[slot] = null;
    if (!engaged) return;
    const session = this.session;
    if (this.pinchAssembles(session, slot)) {
      // Either hand lost: both holds follow ON_TRACKING_LOSS, and a joint is never created (requirement 110).
      this.noteGap(session!, now);
      if (ON_TRACKING_LOSS === 'cancel') this.cancelSession('loss');
      else this.commitSession(false);
    } else if (session && session.owner === slot) {
      this.noteGap(session, now);
      if (session.kind === 'grab') {
        if (ON_TRACKING_LOSS === 'cancel') this.cancelSession('loss');
        else this.commitSession();
      } else {
        this.finishQuietly();
      }
    } else if (session?.joiner?.slot === slot) {
      this.leaveJoiner();
    }
  }

  // ---- fist events (Task 7) --------------------------------------------------------------------------------------------

  private handleFistEvents(slot: HandSlot, events: readonly FistEvent[], now: number): void {
    for (const event of events) {
      switch (event.type) {
        case 'fist-engage': this.onFistEngage(slot); break;
        case 'fist-move-start': this.onFistMoveStart(slot); break;
        case 'fist-release': this.onFistRelease(slot, event.moved); break;
        case 'fist-lost': this.onFistLost(slot, now); break;
      }
    }
  }

  private onFistEngage(slot: HandSlot): void {
    const track = this.tracks[slot];
    // Closing the hand passes through a short thumb-index distance: this hand's pinch, which has not left its dead zone (the fist
    // never engages otherwise), gives way to the fist with nothing committed (requirement 90). A pinch that belongs to a two-hand
    // gesture never gets here (`keepsPinch`, Task 12), so the fist that joins another hand's gesture is always one made without a pinch.
    if (track.pinch.engaged) this.dropPinch(slot);
    const target = this.port.pick(track.palm);
    const session = this.session;
    if (session) {
      // Another hand's gesture runs: the fist joins it only if the rule has a row for it (the assemble row of a hold), else it is inert.
      const gesture = session.owner !== slot && !session.joiner ? this.join(this.ruleOwner(session), { kind: 'fist', target }, this.gate, this.contextOf(session)) : null;
      if (gesture === 'assemble' && target.kind === 'part') {
        // The scene may refuse (an object it does not know, the mouse busy): the fist is inert then.
        const assemble = this.port.beginAssemble?.(session.scene as HoldSession, target.objectId, target.hit) ?? null;
        if (assemble) {
          this.startJoiner(session, slot, gesture, 'fist', target);
          session.joiner!.assemble = assemble;
          recordAssemble(this.stats);
          return;
        }
      } else if (gesture) {
        this.startJoiner(session, slot, gesture, 'fist', target);
        return;
      }
      this.blocked[slot] = 'inert';
      recordInert(this.stats);
      return;
    }
    const action = decideFist(target, { objectCount: this.objectCount, gate: this.gate });
    // Nothing to hold: the hand shows a hollow fist until it opens.
    if (action.kind === 'none') return;
    this.port.activate?.(action.objectId);
    const scene = this.port.beginHold?.(action.objectId, action.hit) ?? null;
    if (!scene) return;
    this.session = { owner: slot, kind: 'hold', input: 'fist', scene, target, ref: track.palm, moved: false, turned: false, missingSince: null, joiner: null, frozen: false, applied: null };
  }

  /** Puts an engaged pinch of this hand away without committing anything: its own session ends, or it leaves the gesture it joined. */
  private dropPinch(slot: HandSlot): void {
    const track = this.tracks[slot];
    const session = this.session;
    if (session?.owner === slot) this.finishQuietly();
    else if (session?.joiner?.slot === slot) this.leaveJoiner();
    track.pinch = { ...track.pinch, engaged: false, streak: 0, streakSince: null, engagePoint: null, moved: false };
    this.blocked[slot] = null;
  }

  private onFistMoveStart(slot: HandSlot): void {
    const session = this.session;
    if (!session || session.owner !== slot || session.kind !== 'hold') return;
    session.moved = true;
    recordDrag(this.stats);
  }

  private onFistRelease(slot: HandSlot, moved: boolean): void {
    const session = this.session;
    if (session?.joiner?.assemble && (session.owner === slot || session.joiner.slot === slot)) {
      // Either fist opening ends the assemble for both hands (requirement 61); the other fist is inert until it opens.
      this.commitSession(true);
    } else if (session?.owner === slot && session.kind === 'hold') {
      if (moved || session.moved) this.commitSession();
      else this.cancelQuietly();
    } else if (session?.joiner?.slot === slot) {
      this.leaveJoiner();
    }
    this.blocked[slot] = null;
  }

  private onFistLost(slot: HandSlot, now: number): void {
    this.blocked[slot] = null;
    const session = this.session;
    if (session?.joiner?.assemble && (session.owner === slot || session.joiner.slot === slot)) {
      // Either hand lost: both holds follow ON_TRACKING_LOSS, and a joint is never created (requirement 62).
      this.noteGap(session, now);
      if (ON_TRACKING_LOSS === 'cancel') this.cancelSession('loss');
      else this.commitSession(false);
    } else if (session?.owner === slot && session.kind === 'hold') {
      this.noteGap(session, now);
      if (ON_TRACKING_LOSS === 'cancel') this.cancelSession('loss');
      else this.commitSession();
    } else if (session?.joiner?.slot === slot) {
      this.leaveJoiner();
    }
  }

  // ---- sessions ------------------------------------------------------------------------------------------------------

  private finishOnRelease(session: Session, tap: boolean): void {
    if (session.kind === 'grab') {
      // A part that was turned by the other hand is committed although the owner never left its dead zone (requirement 97).
      if (!tap || session.turned) this.commitSession();
      else this.cancelQuietly();
    } else if (session.kind === 'orbit') {
      (session.scene as OrbitSession).end();
      this.endSession(session);
    } else if (session.kind === 'press') {
      const id = session.pressId;
      this.endSession(session);
      if (tap && id !== undefined) this.port.press(id);
    }
  }

  /** `allowJoin` matters to an assemble only: false (a lost hand that is kept) commits the moves and never creates a joint. */
  private commitSession(allowJoin = true): void {
    const session = this.session;
    if (!session) return;
    const joiner = session.joiner;
    if (joiner?.assemble) {
      if (allowJoin && joiner.ready) recordJoined(this.stats);
      joiner.assemble.commit(allowJoin);
    } else {
      (session.scene as GrabSession).commit();
    }
    recordCommit(this.stats);
    this.endSession(session);
  }

  /** The scene's cancel of the running gesture: both holds of an assemble, the one session of anything else. */
  private cancelScene(session: Session): void {
    const assemble = session.joiner?.assemble;
    if (assemble) assemble.cancel();
    else (session.scene as GrabSession | HoldSession).cancel();
  }

  /** A cancel that is a tap or a quiet end, not counted and not reported. */
  private cancelQuietly(): void {
    const session = this.session;
    if (!session) return;
    this.cancelScene(session);
    this.endSession(session);
  }

  private cancelSession(reason: CancelReason): void {
    const session = this.session;
    if (!session) return;
    this.cancelScene(session);
    recordCancel(this.stats);
    this.endSession(session);
    this.onCancelled?.(reason);
  }

  /** Ends an orbit or a press without a notice; a grab or a hold is put back. */
  private finishQuietly(): void {
    const session = this.session;
    if (!session) return;
    if (session.kind === 'orbit') (session.scene as OrbitSession).end();
    else if (isEditing(session.kind)) this.cancelScene(session);
    this.endSession(session);
  }

  /** The owner's gesture is over: a joiner that is still pinching stays inert until it releases. */
  private endSession(session: Session): void {
    const joiner = session.joiner;
    this.session = null;
    if (joiner && this.tracks[joiner.slot].pinch.engaged) {
      this.blocked[joiner.slot] = 'passive';
      recordInert(this.stats);
    }
    // In a two-pinch join either pinch can end the gesture while the other is still closed: that one stays inert until it opens.
    if (joiner?.assemble && session.input === 'pinch' && this.tracks[session.owner].pinch.engaged) this.blocked[session.owner] = 'passive';
  }

  /** The joiner leaves; its effect stays. The owner continues from where it is, re-based so nothing jumps. */
  private leaveJoiner(): void {
    const session = this.session;
    if (!session?.joiner) return;
    // An assemble has no "leave": its two holds end together, and nothing is committed.
    if (session.joiner.assemble) {
      this.cancelQuietly();
      return;
    }
    session.joiner = null;
    session.ref = this.ownerPoint(session);
    session.scene?.rebase();
    // This re-base is the resume of a freeze that the joiner's opening caused; if the owner is opening too, the next frame freezes again.
    session.frozen = false;
  }

  private noteGap(session: Session, now: number): void {
    if (session.missingSince === null) return;
    recordDragGap(this.stats, now - session.missingSince);
    session.missingSince = null;
  }

  // ---- following the hands ---------------------------------------------------------------------------------------------

  /** After the events of a frame: owner preview, joiner measurement, gap bookkeeping and the debug numbers. */
  private follow(now: number): void {
    const session = this.session;
    // A hand that has started to open freezes the whole gesture: nothing below moves the scene until it closes again or is released.
    const frozen = session ? this.updateFreeze(session) : false;
    if (session) {
      const owner = this.tracks[session.owner];
      if (!this.present[session.owner]) {
        if (session.missingSince === null && session.kind !== 'press') {
          session.missingSince = now;
          recordDragLoss(this.stats);
        }
      } else {
        this.noteGap(session, now);
        // The owner moves once it has left the dead zone: its pinch for a grab or an orbit, its fist for a hold.
        const moved = session.input === 'fist' ? owner.fist.moved : owner.pinch.moved;
        if (!frozen && !session.joiner && moved && session.scene) {
          const point = this.ownerPoint(session);
          const offset = { x: point.x - session.ref.x, y: point.y - session.ref.y };
          if (isEditing(session.kind)) {
            if (!(session.scene as GrabSession | HoldSession).preview(offset)) {
              this.cancelSession('external');
              this.blocked[session.owner] = 'passive';
            }
          } else {
            (session.scene as OrbitSession).preview(offset);
          }
        }
      }
    }
    const joined = this.session?.joiner;
    if (!frozen && this.session && joined?.assemble && this.present[joined.slot] && this.present[this.session.owner]) {
      this.stepAssemble(this.session, joined, now);
    }
    if (this.session && joined && this.present[joined.slot] && this.present[this.session.owner]) {
      const from = this.ownerPoint(this.session);
      const to = this.joinerPoint(joined);
      const span = pairSpan(from, to);
      const angle = this.joinerAngle(this.session, joined);
      // A fist that turns the part like a knob reads its own twist, wherever it is and however far from the owner (requirement 112).
      const knob = joined.input === 'fist' && joined.gesture === 'rotate';
      if (!frozen && (knob || (span >= TWO_HAND_MIN_SPAN_PX && joined.span >= TWO_HAND_MIN_SPAN_PX))) joined.angle += angleDelta(joined.lastAngle, angle);
      joined.lastAngle = angle;
      joined.span = span;
      if (!frozen && joined.gesture === 'zoom' && this.session.kind === 'orbit') {
        const ratio = zoomRatio({ startSpan: joined.startSpan, span, deadZonePx: ZOOM_DEAD_ZONE_PX, minSpanPx: TWO_HAND_MIN_SPAN_PX });
        if (ratio !== joined.zoom) {
          joined.zoom = ratio;
          (this.session.scene as OrbitSession).zoom?.(ratio);
        }
      }
      if (!frozen && joined.gesture === 'rotate' && this.session.kind === 'grab') {
        // The accumulated turn less the dead zone, so leaving the dead zone does not jump (requirement 96). The part's move holds still.
        const rotated = beyondDeadZone(joined.angle, ROTATE_DEAD_ZONE_DEG);
        if (rotated !== joined.rotated) {
          joined.rotated = rotated;
          if (rotated !== 0) this.session.turned = true;
          const grab = this.session.scene as GrabSession;
          if (grab.rotate && !grab.rotate(rotated)) {
            const slot = joined.slot;
            const owner = this.session.owner;
            this.cancelSession('external');
            this.blocked[owner] = 'passive';
            this.blocked[slot] = 'passive';
          }
        }
      }
      if (!frozen && this.session && joined.gesture === 'explode' && this.session.kind === 'hold') {
        const viewportHeight = this.port.viewportHeight?.() ?? 0;
        if (viewportHeight > 0) {
          const amount = explodeAmount({
            start: joined.startValue, startSpan: joined.startSpan, span, deadZonePx: EXPLODE_DEAD_ZONE_PX, viewportHeight, fullFraction: EXPLODE_FULL_FRACTION,
          });
          // The port hears only about a change of the rounded value (requirement 64).
          if (amount !== joined.explode) {
            joined.explode = amount;
            this.port.setExplode?.(amount);
          }
        }
      }
    }
    for (const slot of [0, 1] as const) {
      const track = this.tracks[slot];
      recordHand(this.stats, slot, {
        pinchM: this.present[slot] ? track.pinchM : null, pinching: track.pinch.engaged, target: targetKey(track.settle.settled),
        curl: this.present[slot] ? track.curl : null, fist: track.fist.engaged,
      });
    }
  }

  /** Whether a hand of this track is opening: an engaged pinch above PINCH_ENGAGE_M, or an engaged fist above FIST_ENGAGE_RATIO. */
  private isOpening(track: Track, input: 'pinch' | 'fist'): boolean {
    if (input === 'fist') return track.fist.engaged && track.curl !== null && track.curl > FIST_ENGAGE_RATIO;
    return track.pinch.engaged && track.pinchM !== null && track.pinchM > PINCH_ENGAGE_M;
  }

  /**
   * Whether the running gesture is frozen (requirement 101): its owner or its joiner is opening, so the hand movement of the opening
   * is not applied and the preview stays. A hand that is missing leaves the state as it was. When every hand has closed again the
   * gesture resumes from the frozen point (resume).
   */
  private updateFreeze(session: Session): boolean {
    if (session.kind === 'press') return false;
    const joiner = session.joiner;
    if (!this.present[session.owner] || (joiner && !this.present[joiner.slot])) return session.frozen;
    const opening = this.isOpening(this.tracks[session.owner], session.input)
      || (joiner !== null && this.isOpening(this.tracks[joiner.slot], joiner.input));
    if (opening) {
      session.frozen = true;
      return true;
    }
    if (session.frozen) {
      session.frozen = false;
      this.resume(session);
    }
    return false;
  }

  /**
   * The hands have closed again before the release was confirmed: every measurement restarts from where the gesture froze, so nothing
   * jumps (requirement 101). The scene is re-based like after a joiner leaves; an assemble has no re-base, so its two palm
   * references move by what the palms travelled since the last frame that moved it.
   */
  private resume(session: Session): void {
    const joiner = session.joiner;
    const owner = this.ownerPoint(session);
    if (joiner?.assemble) {
      const shift = (ref: Point, from: Point, to: Point): Point => ({ x: ref.x + to.x - from.x, y: ref.y + to.y - from.y });
      session.ref = shift(session.ref, session.applied ?? session.ref, owner);
      joiner.ref = shift(joiner.ref, joiner.applied ?? joiner.ref, this.joinerPoint(joiner));
      return;
    }
    session.scene?.rebase();
    session.ref = { ...owner };
    if (!joiner) return;
    const to = this.joinerPoint(joiner);
    joiner.startSpan = pairSpan(owner, to);
    joiner.startAngle = this.joinerAngle(session, joiner);
    joiner.lastAngle = joiner.startAngle;
    joiner.angle = 0;
    joiner.rotated = 0;
    joiner.zoom = 1;
    joiner.startValue = joiner.explode;
  }

  /**
   * One frame of a running assemble: both fists move their assemblies (the owner does not freeze, unlike the other two-hand gestures),
   * and the scene tells whether the faces snap. A palm that has not left its dead zone offsets nothing.
   */
  private stepAssemble(session: Session, joiner: Joiner, now: number): void {
    const assemble = joiner.assemble!;
    const owner = this.tracks[session.owner];
    const second = this.tracks[joiner.slot];
    // Each hand moves its object by its own point (the palm of a fist, the cursor of a pinch) once it has left its dead zone.
    const ownerPoint = this.ownerPoint(session);
    const joinerPoint = this.joinerPoint(joiner);
    const ownerMoved = session.input === 'fist' ? owner.fist.moved : owner.pinch.moved;
    const joinerMoved = joiner.input === 'fist' ? second.fist.moved : second.pinch.moved;
    const ownerOffset = ownerMoved ? { x: ownerPoint.x - session.ref.x, y: ownerPoint.y - session.ref.y } : { x: 0, y: 0 };
    const joinerOffset = joinerMoved ? { x: joinerPoint.x - joiner.ref.x, y: joinerPoint.y - joiner.ref.y } : { x: 0, y: 0 };
    const result = assemble.preview(ownerOffset, joinerOffset, now);
    session.applied = { ...ownerPoint };
    joiner.applied = { ...joinerPoint };
    if (!result) {
      // The scene changed under one of the holds: both objects go back, and both fists stay inert until they open.
      const slot = joiner.slot;
      this.cancelSession('external');
      this.blocked[session.owner] = 'passive';
      this.blocked[slot] = 'passive';
      return;
    }
    joiner.ready = result.ready;
    recordSnap(this.stats, {
      gapMm: result.metrics?.gapMm ?? null, angleDeg: result.metrics?.angleDeg ?? null, overlapMm2: result.metrics?.overlapMm2 ?? null, detectMs: result.detectMs,
    });
  }

  // ---- the overlay frame -------------------------------------------------------------------------------------------------

  private visible(track: Track, now: number): boolean {
    return track.pinch.handSeenAt !== null && now - track.pinch.handSeenAt < (this.lossMs ?? HAND_LOST_MS);
  }

  private gestureKind(): GestureKind {
    const session = this.session;
    if (!session) return 'none';
    return session.joiner ? session.joiner.gesture : session.kind;
  }

  private stateOf(slot: HandSlot, track: Track): { state: HandState; target: Target; inert: boolean; objectName?: string; ready?: boolean; input?: 'pinch' | 'fist' } {
    const settled = track.settle.settled;
    const session = this.session;
    if (session?.owner === slot) {
      if (session.kind === 'grab') return { state: 'grab', target: session.target, inert: false };
      if (session.kind === 'orbit') return { state: 'orbit', target: settled, inert: false };
      if (session.kind === 'hold') {
        return { state: 'hold', target: settled, inert: false, objectName: session.target.kind === 'part' ? session.target.objectName : undefined, input: session.input };
      }
      return { state: 'hover', target: settled, inert: false };
    }
    if (session?.joiner?.slot === slot) {
      const joiner = session.joiner;
      // The joining fist of an assemble holds the second object (requirement 63): the same state as the owner's hold, and a ready snap says so.
      if (joiner.assemble) {
        return { state: 'hold', target: settled, inert: false, objectName: joiner.target.kind === 'part' ? joiner.target.objectName : undefined, ready: joiner.ready, input: joiner.input };
      }
      return { state: 'join', target: settled, inert: false, input: joiner.input };
    }
    const blocked = this.blocked[slot];
    if (blocked) return { state: 'locked', target: settled, inert: blocked === 'inert' };
    // A closed fist that holds nothing; grey and dashed instead when the gate does not allow fists (an agent run).
    if (track.fist.engaged) return { state: fistAllowed(this.gate) ? 'fist' : 'locked', target: settled, inert: false };
    if (this.gate.level === 'off') return { state: 'locked', target: settled, inert: false };
    if (settled.kind === 'screen') return { state: 'hover', target: settled, inert: false };
    if (this.gate.level === 'view-only') return { state: 'locked', target: settled, inert: false };
    return { state: settled.kind === 'part' ? 'hover' : 'tracked', target: settled, inert: false };
  }

  private build(now: number, remember = true): OverlayFrame {
    const gesture = this.gestureKind();
    const views: HandView[] = [];
    for (const slot of [0, 1] as const) {
      const track = this.tracks[slot];
      if (!this.visible(track, now)) continue;
      const { state, target, inert, objectName, ready, input } = this.stateOf(slot, track);
      // The joining hand of a pull shows the explode percentage (requirement 95).
      // The joining hand of a turn shows the signed angle so far in degrees (requirement 98).
      const joiner = state === 'join' ? this.session?.joiner : null;
      const value = joiner?.gesture === 'explode' ? Math.round(joiner.explode * 100) : joiner?.gesture === 'rotate' ? Math.round(joiner.rotated) : null;
      views.push({
        slot, state, targetKey: targetKey(track.settle.settled), points: track.points, cursor: track.cursor, palm: track.palm,
        badge: badgeText({ state, target, gesture, value, objectName, inert, ready, input }, this.lang),
        // Only what differs from the default of the state is exposed: a hold by a pinch, a join by a fist (the knob).
        ...((state === 'hold' && input === 'pinch') || (state === 'join' && input === 'fist') ? { input } : {}),
      });
    }
    const session = this.session;
    // While an assemble is ready the label 可以接合 replaces the link line (requirement 58).
    const link = session?.joiner && !(session.joiner.assemble && session.joiner.ready) ? { from: { ...this.ownerPoint(session) }, to: { ...this.joinerPoint(session.joiner) } } : null;
    // While a rotate turns the part, an arc at the owner's cursor shows the angle (requirement 98).
    const turning = session?.joiner?.gesture === 'rotate' && session.joiner.rotated !== 0 ? session.joiner : null;
    const arc = session && turning
      ? { centre: { ...this.ownerPoint(session) }, fromDeg: turning.startAngle, toDeg: turning.startAngle + turning.rotated }
      : null;
    const frame: OverlayFrame = { hands: views, gesture, link, arc };
    if (remember) this.signature = this.signatureOf(frame);
    return frame;
  }

  private signatureOf(frame: OverlayFrame): string {
    return JSON.stringify([frame.gesture, frame.link !== null, frame.hands.map(view => [view.slot, view.state, view.targetKey, view.badge])]);
  }
}
