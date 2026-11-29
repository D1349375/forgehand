import type { RecordedFrame } from '../../src/fit/recorder';
import type { HandLandmarks, Landmark } from '../../src/try-on/arm-pose';
import { syntheticHand } from './synthetic-hand';

/**
 * Synthetic noisy landmark sequences for the replay of body fit (spec body-fit Task 4, design 12.1): a hand of known size seen by a
 * square 480 pixel frame at about 9 frames per second, with landmark noise like a webcam's (about one pixel in the image, a few
 * millimetres in the metric world landmarks). No elbow is visible, so the forearm continues the hand axis. A seeded generator makes
 * every run the same. They stand in for a real recording (decision 13: recordings are never committed).
 */

export const SEQUENCE_FRAME = 480;
/** Metres of noise (one standard deviation) on each metric world landmark coordinate. */
export const WORLD_NOISE_M = 0.0015;
/** Fraction of the frame of noise on each image landmark coordinate: 0.0015 of 480 pixels is about 0.7 pixel. */
export const IMAGE_NOISE = 0.0015;

export interface SequenceOptions {
  seed?: number;
  seconds?: number;
  fps?: number;
  /** Image noise as a fraction of the frame; default `IMAGE_NOISE`. */
  imageNoise?: number;
  worldNoiseM?: number;
}

/** A small seeded generator (mulberry32) with a normal sample (Box-Muller). */
export function seeded(seed: number): { next: () => number; normal: () => number } {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}

interface Pose {
  /** Shift of the whole hand in frame fractions. */
  dx: number;
  dy: number;
  side: 'left' | 'right';
  /** The across-palm direction reversed in this frame, like a palm facing or away ambiguity. */
  flipped: boolean;
  /** No hand in this frame. */
  absent: boolean;
}

const rest: Pose = { dx: 0, dy: 0, side: 'right', flipped: false, absent: false };

const noisy = (point: Landmark, dx: number, dy: number, sigma: number, rng: ReturnType<typeof seeded>): Landmark =>
  ({ ...point, x: point.x + dx + sigma * rng.normal(), y: point.y + dy + sigma * rng.normal() });

/** One tracked frame at time `t` with the hand in `pose`. */
function frameAt(t: number, pose: Pose, rng: ReturnType<typeof seeded>, options: Required<SequenceOptions>): RecordedFrame {
  if (pose.absent) return { t, width: SEQUENCE_FRAME, height: SEQUENCE_FRAME, hands: [], body: [] };
  // The geometry stays that of one hand; only the label the model gives it flips (`syntheticHand` would mirror the layout with the side).
  const hand: HandLandmarks = syntheticHand({ cursor: { x: 0.5, y: 0.5 }, pinchM: 0.1, size: 0.3, side: 'right' });
  let points = hand.points.map(point => noisy(point, pose.dx, pose.dy, options.imageNoise, rng));
  let world = hand.world!.map(point => ({
    ...point, x: point.x + options.worldNoiseM * rng.normal(), y: point.y + options.worldNoiseM * rng.normal(), z: point.z + options.worldNoiseM * rng.normal(),
  }));
  if (pose.flipped) {
    const swap = <T extends { x: number }>(list: T[]): T[] => list.map((point, index) => index === 5 ? { ...point, x: list[17]!.x } : index === 17 ? { ...point, x: list[5]!.x } : point);
    points = swap(points);
    world = swap(world);
  }
  return { t, width: SEQUENCE_FRAME, height: SEQUENCE_FRAME, hands: [{ points, world, side: pose.side }], body: [] };
}

function sequence(options: SequenceOptions, pose: (second: number, index: number) => Partial<Pose>): RecordedFrame[] {
  const resolved: Required<SequenceOptions> = {
    seed: options.seed ?? 7, seconds: options.seconds ?? 12, fps: options.fps ?? 9, imageNoise: options.imageNoise ?? IMAGE_NOISE, worldNoiseM: options.worldNoiseM ?? WORLD_NOISE_M,
  };
  const rng = seeded(resolved.seed);
  const count = Math.round(resolved.seconds * resolved.fps);
  const frames: RecordedFrame[] = [];
  for (let index = 0; index < count; index++) {
    const second = index / resolved.fps;
    frames.push(frameAt(1000 + second * 1000, { ...rest, ...pose(second, index) }, rng, resolved));
  }
  return frames;
}

/** The hand held still for `seconds` (12 by default: a 10 second hold, R75). */
export const stillWrist = (options: SequenceOptions = {}): RecordedFrame[] => sequence(options, () => ({}));

/** The hand drifting 0.02 of the frame per second (about 8 mm per second at this scale) along the screen's x axis, then back. */
export const slowMove = (options: SequenceOptions = {}): RecordedFrame[] =>
  sequence({ seconds: 10, ...options }, second => ({ dx: 0.02 * (second < 5 ? second : 10 - second) }));

/** The hand swept across 0.3 of the frame twice a second, fast enough to blur a real wrist. */
export const fastMove = (options: SequenceOptions = {}): RecordedFrame[] =>
  sequence({ seconds: 8, ...options }, second => ({ dx: 0.15 * Math.sin(2 * Math.PI * 0.8 * second), dy: 0.05 * Math.sin(2 * Math.PI * 0.4 * second) }));

/** The hand held still, missing from 4.0 s to 4.4 s (a 400 ms loss). */
export const lossOf400ms = (options: SequenceOptions = {}): RecordedFrame[] =>
  sequence({ seconds: 8, ...options }, second => ({ absent: second >= 4 && second < 4.4 }));

/** The hand held still while the handedness label flips for 3 frames at 3 s and for 3 frames at 6 s (the hand-only fallback flipped 36 times, docs/PRIOR_WORK.md). */
export const handednessFlip = (options: SequenceOptions = {}): RecordedFrame[] =>
  sequence({ seconds: 8, ...options }, (second, index) => ({ side: (index >= 27 && index < 30) || (index >= 54 && index < 57) ? 'left' : 'right' }));

/** The hand held still, its across-palm direction reversed for one frame at 3 s and for two frames at 6 s (a half-turn roll flip). */
export const halfTurnRollFlip = (options: SequenceOptions = {}): RecordedFrame[] =>
  sequence({ seconds: 8, ...options }, (second, index) => ({ flipped: index === 27 || index === 54 || index === 55 }));

/** Every sequence by name, for the replay test. */
export const sequences = { stillWrist, slowMove, fastMove, lossOf400ms, handednessFlip, halfTurnRollFlip } as const;
