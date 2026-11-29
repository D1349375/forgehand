import type { Quaternion } from 'three';
import { median, spread } from '../../shared/fit';
import { RECORDER_MAX_MS, REPLAY_STILL_MIN_MS, REPLAY_STILL_WINDOW_MS, STILL_MM_PER_S } from '../../shared/fit-constants';
import type { TrackedFrame } from '../hands/useHandTracking';
import { ARM_HOLD_MS, ArmTracker, type HandLandmarks, type Landmark } from '../try-on/arm-pose';
import { AnchorSmoother, poseHand, SideLock, type WearSample } from './anchor';
import { mmPerPx } from './measure';

/**
 * The landmark recorder and the replay tool (body fit design 8.6; R46, R75). `?fit=record` saves the tracked landmarks of a
 * session, without any image or mask, to a JSON file through a download the user starts; the file is never uploaded and never
 * committed (decision 13). `replay` runs a recording, or a synthetic sequence, through the same tracker, side lock and anchor
 * that the page uses and reports the four stability metrics of R75.
 */

// The constants of R75 and the replay live in shared/fit-constants.ts; `ARM_HOLD_MS` is the hold the arm sample carries.
export const RECORDING_VERSION = 1;

/** One tracked frame without its image and mask: only landmarks. Times are `performance.now()` milliseconds. */
export interface RecordedFrame {
  t: number;
  width: number;
  height: number;
  hands: HandLandmarks[];
  body: Landmark[];
}

const round = (value: number): number => Math.round(value * 1e5) / 1e5;
const roundLandmark = (point: Landmark): Landmark => ({
  x: round(point.x), y: round(point.y), z: round(point.z), ...(point.visibility === undefined ? {} : { visibility: round(point.visibility) }),
});

/** Keeps the landmarks of the tracked frames while recording, at most `RECORDER_MAX_MS` of them. */
export class LandmarkRecorder {
  private frames: RecordedFrame[] = [];
  private on = false;

  get recording(): boolean { return this.on; }
  get count(): number { return this.frames.length; }

  start(): void {
    this.frames = [];
    this.on = true;
  }

  /** Adds one frame while recording; the oldest frames go when the recording is longer than `RECORDER_MAX_MS`. */
  push(frame: Pick<TrackedFrame, 'capturedAt' | 'width' | 'height' | 'hands' | 'body'>): void {
    if (!this.on) return;
    this.frames.push({
      t: frame.capturedAt, width: frame.width, height: frame.height,
      hands: frame.hands.map(hand => ({
        points: hand.points.map(roundLandmark),
        ...(hand.world ? { world: hand.world.map(roundLandmark) } : {}),
        side: hand.side,
      })),
      body: frame.body.map(roundLandmark),
    });
    while (this.frames.length > 1 && frame.capturedAt - this.frames[0]!.t > RECORDER_MAX_MS) this.frames.shift();
  }

  /** Stops and returns the frames. */
  stop(): RecordedFrame[] {
    this.on = false;
    const frames = this.frames;
    this.frames = [];
    return frames;
  }
}

export const recordingJson = (frames: readonly RecordedFrame[]): string => JSON.stringify({ version: RECORDING_VERSION, frames });

/** `forgehand-fit-recording-20261128-1405.json`. */
export function recordingFileName(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `forgehand-fit-recording-${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}.json`;
}

/** Offers the recording as a file download: a Blob link the user starts. Nothing is uploaded. */
export function downloadRecording(frames: readonly RecordedFrame[], date: Date = new Date()): void {
  const blob = new Blob([recordingJson(frames)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = recordingFileName(date);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a recording file's text; throws when it is not a recording of this version. */
export function parseRecording(text: string): RecordedFrame[] {
  const data = JSON.parse(text) as { version?: number; frames?: RecordedFrame[] };
  if (data.version !== RECORDING_VERSION || !Array.isArray(data.frames)) throw new Error('Not a body-fit landmark recording.');
  return data.frames;
}

// ---------------------------------------------------------------------------
// Replay

export interface ReplayResult {
  frames: number;
  /** Frames in which the hand model found a hand. */
  handFrames: number;
  /** Hand frames in which the object was placed (a held pose counts as placed). */
  placedFrames: number;
  /** `placedFrames / handFrames`; target at least `TARGET_PLACED_SHARE`. Null without hand frames. */
  placedShare: number | null;
  /** 99th percentile of the rotation between two consecutive placed frames, in degrees; target at most `TARGET_ROTATION_P99_DEG`. */
  rotationP99Deg: number | null;
  /** RMS jitter of the placed wrist over stretches where it was still, in millimetres; target at most `TARGET_JITTER_RMS_MM`. Null without a still stretch. */
  jitterRmsMm: number | null;
  /** Spread of the smoothed scale over the longest still stretch, as a fraction; target at most `TARGET_SCALE_SPREAD`. */
  scaleSpread: number | null;
  /** Length of that still stretch in milliseconds. */
  stillMs: number;
}

/** The p-th percentile (0 to 1) by the nearest-rank method; null for an empty list. */
export function percentile(values: readonly number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
}

interface Placed { t: number; x: number; y: number; orientation: Quaternion }

/**
 * Runs a recording through `ArmTracker`, the side lock and the anchor, and reports the metrics of R75 (R46). The anchor is read at the
 * time of each frame plus `latencyMs` (default 40 ms, about the recognition delay), as the page reads it on the next rendered frame.
 * A stretch where the wrist moved less than `STILL_MM_PER_S` over `REPLAY_STILL_WINDOW_MS` is still; the jitter is the RMS distance of the
 * placed wrist from its own average over the same window, so a slow drift does not count as jitter.
 */
export function replay(frames: readonly RecordedFrame[], options: { latencyMs?: number } = {}): ReplayResult {
  const latency = options.latencyMs ?? 40;
  const tracker = new ArmTracker();
  const lock = new SideLock();
  const smoother = new AnchorSmoother();
  let handFrames = 0;
  let placedFrames = 0;
  let interval: number | null = null;
  let lastT: number | null = null;
  const placed: (Placed | null)[] = [];
  const raw: ({ t: number; x: number; y: number } | null)[] = [];
  const scales: (number | null)[] = [];
  let previous: Quaternion | null = null;
  const rotations: number[] = [];

  for (const frame of frames) {
    const t = frame.t;
    if (lastT !== null) interval = interval === null ? t - lastT : interval + 0.3 * (t - lastT - interval);
    lastT = t;
    const hasHand = frame.hands.length > 0;
    if (hasHand) handFrames++;
    const pose = tracker.update(frame, t);
    const accepted = pose !== null && lock.accept(pose.side, t);
    let rawScale: number | null = null;
    if (accepted) {
      const hand = poseHand(frame, pose);
      rawScale = hand ? (mmPerPx(hand, frame) ?? null) : null;
      const sample: WearSample = {
        ...pose, seenAt: t + latency, capturedAt: t, validUntil: t + Math.max(ARM_HOLD_MS, 2 * latency + 100),
        mmPerUnit: rawScale === null ? null : rawScale * frame.height, intervalMs: interval,
      };
      smoother.push(sample);
    }
    const anchor = smoother.update(t + latency, accepted);
    const scale = smoother.scale.current;
    scales.push(scale);
    raw.push(accepted && scale !== null && pose ? { t, x: pose.wrist.x * scale, y: pose.wrist.y * scale } : null);
    if (anchor && anchor.opacity > 0) {
      if (hasHand) placedFrames++;
      const entry: Placed = { t, x: anchor.position.x * anchor.mmPerUnit, y: anchor.position.y * anchor.mmPerUnit, orientation: anchor.orientation };
      placed.push(entry);
      if (previous) rotations.push(previous.angleTo(entry.orientation) * 180 / Math.PI);
      previous = entry.orientation;
    } else {
      placed.push(null);
      previous = null;
    }
  }

  // Still stretches: the raw wrist moved less than STILL_MM_PER_S over REPLAY_STILL_WINDOW_MS.
  const half = REPLAY_STILL_WINDOW_MS / 2;
  const limit = STILL_MM_PER_S * REPLAY_STILL_WINDOW_MS / 1000;
  const still = frames.map((frame, index) => {
    const here = raw[index];
    if (!here) return false;
    const before = raw.filter(entry => entry && entry.t >= frame.t - half && entry.t < frame.t) as { x: number; y: number }[];
    const after = raw.filter(entry => entry && entry.t > frame.t && entry.t <= frame.t + half) as { x: number; y: number }[];
    if (before.length < 2 || after.length < 2) return false;
    const mean = (list: { x: number; y: number }[], key: 'x' | 'y') => list.reduce((sum, item) => sum + item[key], 0) / list.length;
    return Math.hypot(mean(after, 'x') - mean(before, 'x'), mean(after, 'y') - mean(before, 'y')) < limit;
  });
  const runs: [number, number][] = [];
  for (let i = 0; i < frames.length;) {
    if (!still[i]) { i++; continue; }
    let j = i;
    while (j + 1 < frames.length && still[j + 1]) j++;
    if (frames[j]!.t - frames[i]!.t >= REPLAY_STILL_MIN_MS) runs.push([i, j]);
    i = j + 1;
  }
  let squared = 0;
  let count = 0;
  let longest: [number, number] | null = null;
  for (const [from, to] of runs) {
    if (!longest || frames[to]!.t - frames[from]!.t > frames[longest[1]]!.t - frames[longest[0]]!.t) longest = [from, to];
    for (let i = from; i <= to; i++) {
      const here = placed[i];
      if (!here) continue;
      const near = placed.slice(from, to + 1).filter((entry): entry is Placed => entry !== null && Math.abs(entry.t - here.t) <= half);
      if (near.length < 3) continue;
      const mx = near.reduce((sum, entry) => sum + entry.x, 0) / near.length;
      const my = near.reduce((sum, entry) => sum + entry.y, 0) / near.length;
      squared += (here.x - mx) ** 2 + (here.y - my) ** 2;
      count++;
    }
  }
  let scaleSpread: number | null = null;
  if (longest) {
    const values = scales.slice(longest[0], longest[1] + 1).filter((value): value is number => value !== null);
    if (values.length >= 3) scaleSpread = spread(values) / median(values);
  }
  return {
    frames: frames.length,
    handFrames,
    placedFrames,
    placedShare: handFrames ? placedFrames / handFrames : null,
    rotationP99Deg: percentile(rotations, 0.99),
    jitterRmsMm: count ? Math.sqrt(squared / count) : null,
    scaleSpread,
    stillMs: longest ? frames[longest[1]]!.t - frames[longest[0]]!.t : 0,
  };
}
