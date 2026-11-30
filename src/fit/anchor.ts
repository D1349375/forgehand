import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { median, spread as madSpread } from '../../shared/fit';
import {
  ANCHOR_D_CUTOFF_HZ, ANCHOR_DIRECTION_BETA, ANCHOR_DIRECTION_MIN_CUTOFF_HZ, ANCHOR_EASE_MS, ANCHOR_POSITION_BETA, ANCHOR_POSITION_MIN_CUTOFF_HZ,
  FIT_FADE_MS, FIT_HOLD_MS, MAX_PREDICT_MS, PALM_WIDTH_FALLBACK_MM, SCALE_JUMP, SCALE_TAU_MS, SIDE_LOCK_RELEASE_MS,
} from '../../shared/fit-constants';
import { armCandidates, type ArmSample, type ArmSide, type HandLandmarks, type LandmarkFrame } from '../try-on/arm-pose';

/**
 * The anchor of the worn object (body fit design 8.1): the smoothed, predicted pose of the wrist in the video's own
 * units (frame heights), with the scale in millimetres, the hold and fade of a lost hand, and the lock on the worn side.
 * Pure TypeScript on Three.js math classes, so unit tests and the replay of a recording run in Node.
 *
 * The body frame follows `ArmTracker`: its x axis is `radial`, y runs along the forearm toward the hand, z is the
 * normal, which points to the back of the hand when the tracker's side matches the picture (see `placement.ts`).
 */

/** An arm sample with the scale and the tracking interval the anchor needs. */
export interface WearSample extends ArmSample {
  /** Millimetres per frame-height unit from the metric hand landmarks (card calibration not applied), or null without them. */
  mmPerUnit: number | null;
  /** Smoothed time between two tracking results; the hold of a lost hand lasts at least two of them (R44). */
  intervalMs: number | null;
}

// ---------------------------------------------------------------------------
// One Euro filter of one number (Casiez, Roussel and Vogel, CHI 2012), with the same maths as `src/hands/one-euro.ts`.

const alpha = (cutoffHz: number, dt: number): number => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dt));

class ScalarFilter {
  private value = 0;
  private raw = 0;
  private derivative = 0;
  private last: number | null = null;

  constructor(private readonly minCutoff: number, private readonly beta: number, private readonly dCutoff: number) {}

  filter(x: number, timeMs: number): number {
    if (this.last === null) {
      this.last = timeMs;
      this.value = x;
      this.raw = x;
      return x;
    }
    const dt = (timeMs - this.last) / 1000;
    if (!(dt > 0)) return this.value;
    this.last = timeMs;
    this.derivative += alpha(this.dCutoff, dt) * ((x - this.raw) / dt - this.derivative);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.derivative), dt) * (x - this.value);
    this.raw = x;
    return this.value;
  }
}

class VectorFilter {
  private readonly axes: ScalarFilter[];
  constructor(size: number, minCutoff: number, beta: number) {
    this.axes = Array.from({ length: size }, () => new ScalarFilter(minCutoff, beta, ANCHOR_D_CUTOFF_HZ));
  }
  filter(values: readonly number[], timeMs: number): number[] {
    return values.map((value, index) => this.axes[index]!.filter(value, timeMs));
  }
}

// ---------------------------------------------------------------------------
// Scale

/**
 * The smoothed scale in millimetres per frame-height unit (R43): an exponential average with the time constant
 * `SCALE_TAU_MS`, restarted by a reading that is more than `SCALE_JUMP` away. Keeps the last ten seconds for its spread.
 */
export class ScaleSmoother {
  private value: number | null = null;
  private lastT = 0;
  private history: { t: number; v: number }[] = [];

  /** Takes one reading at time `t` (milliseconds) and returns the smoothed scale. A null or unusable reading changes nothing. */
  push(raw: number | null, t: number): number | null {
    if (raw === null || !(raw > 0) || !Number.isFinite(raw)) return this.value;
    if (this.value === null || Math.abs(raw / this.value - 1) > SCALE_JUMP) {
      this.value = raw;
      this.history = [];
    } else {
      this.value += (1 - Math.exp(-Math.max(0, t - this.lastT) / SCALE_TAU_MS)) * (raw - this.value);
    }
    this.lastT = t;
    this.history.push({ t, v: this.value });
    while (this.history.length > 2 && t - this.history[0]!.t > 10_000) this.history.shift();
    return this.value;
  }

  get current(): number | null { return this.value; }

  reset(): void { this.value = null; this.history = []; }

  /** The spread of the smoothed scale over the last `windowMs`, as a fraction of its median; null with fewer than 3 readings. */
  relativeSpread(windowMs = 10_000): number | null {
    const last = this.history[this.history.length - 1];
    if (!last) return null;
    const values = this.history.filter(entry => last.t - entry.t <= windowMs).map(entry => entry.v);
    if (values.length < 3) return null;
    return madSpread(values) / median(values);
  }
}

// ---------------------------------------------------------------------------
// The worn side

/**
 * The lock on the worn side (R31, R45): the first side seen is worn, and another arm never takes the anchor over. A lock is
 * given up only after the worn arm has been missing for `SIDE_LOCK_RELEASE_MS`. A preferred side (the panel's switch) is
 * locked for good and no other side is accepted.
 */
export class SideLock {
  private locked: ArmSide | null = null;
  private lastSeen = -Infinity;
  private preferred: ArmSide | null;

  constructor(preferred: ArmSide | null = null) {
    this.preferred = preferred;
    this.locked = preferred;
  }

  setPreferred(side: ArmSide | null): void {
    this.preferred = side;
    this.locked = side;
    this.lastSeen = -Infinity;
  }

  get side(): ArmSide | null { return this.locked; }

  /** Whether a pose of `side` seen at `now` is the worn arm. */
  accept(side: ArmSide, now: number): boolean {
    if (this.preferred) {
      if (side !== this.preferred) return false;
      this.lastSeen = now;
      return true;
    }
    if (this.locked && now - this.lastSeen > SIDE_LOCK_RELEASE_MS) this.locked = null;
    this.locked ??= side;
    if (side !== this.locked) return false;
    this.lastSeen = now;
    return true;
  }

  reset(): void {
    this.locked = this.preferred;
    this.lastSeen = -Infinity;
  }
}

/** The hand of `frame` that belongs to `pose`: the one whose wrist is nearest to the pose's wrist. */
export function poseHand(frame: Pick<LandmarkFrame, 'hands' | 'width' | 'height'>, pose: Pick<ArmSample, 'wrist'>): HandLandmarks | null {
  const aspect = frame.width / frame.height;
  let best: HandLandmarks | null = null;
  let bestDistance = Infinity;
  for (const hand of frame.hands) {
    const wrist = hand.points[0];
    if (!wrist) continue;
    const distance = Math.hypot((wrist.x - 0.5) * aspect - pose.wrist.x, 0.5 - wrist.y - pose.wrist.y);
    if (distance < bestDistance) { best = hand; bestDistance = distance; }
  }
  return best;
}

/**
 * `frame` with only the hands whose arm is `side`: with a preferred side, the other hand is never given to the tracker, so it cannot be
 * chosen when both hands are in view. A hand with no usable arm placement is dropped.
 */
export function handsOfSide<F extends LandmarkFrame>(frame: F, side: ArmSide): F {
  return { ...frame, hands: frame.hands.filter(hand => armCandidates({ ...frame, hands: [hand] })[0]?.side === side) };
}

// ---------------------------------------------------------------------------
// The anchor

/** What the worn object is placed on, at one rendered frame. */
export interface AnchorFrame {
  /** The wrist, in frame heights (x scaled by the source aspect, y up), predicted to now. */
  position: Vector3;
  /** The body frame: x radial, y toward the hand, z the normal (the back of the hand). */
  orientation: Quaternion;
  /** Smoothed millimetres per frame-height unit. */
  mmPerUnit: number;
  /** 0 to 1: 1 while tracked or held, fading after the hold, fading in when the hand returns. */
  opacity: number;
  /** The tracker's side (the side in the picture; see `placement.trueSide`). */
  side: ArmSide;
  sourceAspect: number;
  /** The scale comes from the metric landmarks (false: from the knuckle width and `PALM_WIDTH_FALLBACK_MM`). */
  metric: boolean;
}

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** The orthonormal axes of a quaternion: the columns of its rotation. */
export function axesOf(orientation: Quaternion): { x: Vector3; y: Vector3; z: Vector3 } {
  const x = new Vector3(1, 0, 0).applyQuaternion(orientation);
  return { x, y: UP.clone().applyQuaternion(orientation), z: FORWARD.clone().applyQuaternion(orientation) };
}

/** A rotation with the given y and z (the x axis follows as `y cross z`); the inputs need not be orthogonal. Null for degenerate input. */
export function orientationOf(y: Vector3, z: Vector3): Quaternion | null {
  const yAxis = y.clone();
  if (yAxis.lengthSq() < 1e-12) return null;
  yAxis.normalize();
  const zAxis = z.clone().addScaledVector(yAxis, -z.dot(yAxis));
  if (zAxis.lengthSq() < 1e-12) return null;
  zAxis.normalize();
  const xAxis = new Vector3().crossVectors(yAxis, zAxis);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

interface Track {
  sample: WearSample;
  at: number;
  /** Filtered wrist in millimetres. */
  mm: Vector3;
  y: Vector3;
  z: Vector3;
}

/**
 * Smooths the pose of the worn wrist (R42 to R45). `push` takes each new tracking result: the wrist (in millimetres, at the
 * smoothed scale), the forearm direction and the back-of-hand normal go through One Euro filters tuned for a still wrist, and the
 * velocity is estimated from the filtered wrist. `update` runs on every rendered frame: it predicts past the recognition delay
 * (at most `MAX_PREDICT_MS`), eases toward the prediction, holds a lost hand for `max(FIT_HOLD_MS, two tracking intervals)`, and
 * fades it out over `FIT_FADE_MS`. A hand that returns after the fade (or on another side) starts afresh and fades in, so the
 * object never flies across the picture.
 */
export class AnchorSmoother {
  readonly scale = new ScaleSmoother();
  private position = new ScalarPair();
  private direction = new VectorFilter(3, ANCHOR_DIRECTION_MIN_CUTOFF_HZ, ANCHOR_DIRECTION_BETA);
  private normal = new VectorFilter(3, ANCHOR_DIRECTION_MIN_CUTOFF_HZ, ANCHOR_DIRECTION_BETA);
  private track: Track | null = null;
  /** Millimetres per millisecond. */
  private readonly velocity = new Vector3();
  private shown: Vector3 | null = null;
  private lostAt: number | null = null;
  private lastUpdate: number | null = null;
  private fadeInFrom: number | null = null;
  private gone = true;
  private recent: { t: number; x: number; y: number }[] = [];

  /** Takes a new tracking result. */
  push(sample: WearSample): void {
    const t = sample.capturedAt ?? sample.seenAt;
    const raw = sample.mmPerUnit ?? (sample.palmWidth > 0 ? PALM_WIDTH_FALLBACK_MM / sample.palmWidth : null);
    const scale = this.scale.push(raw, t);
    if (scale === null) return;
    const previous = this.track;
    let fresh = this.gone || !previous || previous.sample.side !== sample.side || previous.sample.sourceAspect !== sample.sourceAspect;
    if (fresh) this.restart(t, this.gone);
    this.gone = false;
    const axes = axesOf(sample.orientation);
    const filterAll = () => ({
      xy: this.position.filter(sample.wrist.x * scale, sample.wrist.y * scale, t),
      dir: this.direction.filter([axes.y.x, axes.y.y, axes.y.z], t),
      nor: this.normal.filter([axes.z.x, axes.z.y, axes.z.z], t),
    });
    let { xy, dir, nor } = filterAll();
    let y = new Vector3(dir[0], dir[1], dir[2]);
    let z = new Vector3(nor[0], nor[1], nor[2]);
    // A filter that passed through zero (a half turn between two frames) is started again from the new values.
    if (y.lengthSq() < 1e-4 || z.lengthSq() < 1e-4) {
      this.restart(t, true);
      ({ xy, dir, nor } = filterAll());
      y = new Vector3(dir[0], dir[1], dir[2]);
      z = new Vector3(nor[0], nor[1], nor[2]);
      fresh = true;
    }
    const mm = new Vector3(xy.x, xy.y, 0);
    if (!fresh && previous && t > previous.at) this.velocity.lerp(mm.clone().sub(previous.mm).divideScalar(t - previous.at), 0.6);
    else this.velocity.set(0, 0, 0);
    this.track = { sample, at: t, mm, y, z };
    this.lostAt = null;
    this.recent.push({ t, x: mm.x, y: mm.y });
    while (this.recent.length > 1 && t - this.recent[0]!.t > 10_000) this.recent.shift();
  }

  /** Starts the filters again; `fadeIn` also starts the fade-in from `t`. */
  private restart(t: number, fadeIn: boolean): void {
    this.position = new ScalarPair();
    this.direction = new VectorFilter(3, ANCHOR_DIRECTION_MIN_CUTOFF_HZ, ANCHOR_DIRECTION_BETA);
    this.normal = new VectorFilter(3, ANCHOR_DIRECTION_MIN_CUTOFF_HZ, ANCHOR_DIRECTION_BETA);
    this.velocity.set(0, 0, 0);
    this.shown = null;
    this.recent = [];
    if (fadeIn) this.fadeInFrom = t;
  }

  /**
   * The anchor at `now`, or null when nothing is placed. `present` says that a tracking result exists for the latest frame; a
   * missing one starts the hold. Call it once per rendered frame.
   */
  update(now: number, present: boolean): AnchorFrame | null {
    const track = this.track;
    const dt = this.lastUpdate === null ? 0 : MathUtils.clamp(now - this.lastUpdate, 0, 100);
    this.lastUpdate = now;
    if (!track || this.gone) return null;
    if (present) this.lostAt = null;
    else this.lostAt ??= now;
    const hold = Math.max(FIT_HOLD_MS, 2 * (track.sample.intervalMs ?? 0));
    const holdUntil = Math.min(track.sample.validUntil, this.lostAt === null ? Infinity : this.lostAt + hold);
    const out = MathUtils.clamp(1 - (now - holdUntil) / FIT_FADE_MS, 0, 1);
    const fadeIn = this.fadeInFrom === null ? 1 : MathUtils.clamp((now - this.fadeInFrom) / FIT_FADE_MS, 0, 1);
    if (out === 0) {
      this.gone = true;
      this.fadeInFrom = null;
      this.shown = null;
      return null;
    }
    const scale = this.scale.current;
    if (scale === null) return null;
    const ahead = MathUtils.clamp(now - track.at, 0, MAX_PREDICT_MS);
    const target = track.mm.clone().addScaledVector(this.velocity, ahead);
    if (!this.shown) this.shown = target.clone();
    else this.shown.lerp(target, 1 - Math.exp(-dt / ANCHOR_EASE_MS));
    const orientation = orientationOf(track.y, track.z);
    if (!orientation) return null;
    return {
      position: this.shown.clone().divideScalar(scale),
      orientation,
      mmPerUnit: scale,
      opacity: Math.min(out, fadeIn),
      side: track.sample.side,
      sourceAspect: track.sample.sourceAspect,
      metric: track.sample.mmPerUnit !== null,
    };
  }

  /** The RMS distance, in millimetres, of the filtered wrist from its mean over the last `windowMs`; null with fewer than 3 results. */
  jitterMm(windowMs = 2000): number | null {
    const last = this.recent[this.recent.length - 1];
    if (!last) return null;
    const points = this.recent.filter(point => last.t - point.t <= windowMs);
    if (points.length < 3) return null;
    const mx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
    const my = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    return Math.sqrt(points.reduce((sum, point) => sum + (point.x - mx) ** 2 + (point.y - my) ** 2, 0) / points.length);
  }

  /**
   * The filtered wrist at time `t` (the clock of `WearSample.capturedAt`), in frame heights, interpolated between tracking results;
   * a time before the first result gives the first, a time after the last the last. Null before any result or without a scale. The mask
   * of a frame is moved by the difference between now and this (body fit R59).
   */
  positionAt(t: number): { x: number; y: number } | null {
    const scale = this.scale.current;
    const points = this.recent;
    if (scale === null || !points.length) return null;
    let x: number, y: number;
    if (t <= points[0]!.t) { x = points[0]!.x; y = points[0]!.y; }
    else if (t >= points[points.length - 1]!.t) { x = points[points.length - 1]!.x; y = points[points.length - 1]!.y; }
    else {
      let i = 1;
      while (points[i]!.t < t) i++;
      const a = points[i - 1]!, b = points[i]!;
      const f = (t - a.t) / (b.t - a.t);
      x = a.x + (b.x - a.x) * f;
      y = a.y + (b.y - a.y) * f;
    }
    return { x: x / scale, y: y / scale };
  }

  reset(): void {
    this.track = null;
    this.gone = true;
    this.shown = null;
    this.lostAt = null;
    this.lastUpdate = null;
    this.fadeInFrom = null;
    this.velocity.set(0, 0, 0);
    this.recent = [];
    this.scale.reset();
    this.restart(0, false);
  }
}

/** Two One Euro filters, for the x and y of the wrist in millimetres. */
class ScalarPair {
  private readonly x = new ScalarFilter(ANCHOR_POSITION_MIN_CUTOFF_HZ, ANCHOR_POSITION_BETA, ANCHOR_D_CUTOFF_HZ);
  private readonly y = new ScalarFilter(ANCHOR_POSITION_MIN_CUTOFF_HZ, ANCHOR_POSITION_BETA, ANCHOR_D_CUTOFF_HZ);
  filter(x: number, y: number, t: number): { x: number; y: number } {
    return { x: this.x.filter(x, t), y: this.y.filter(y, t) };
  }
}
