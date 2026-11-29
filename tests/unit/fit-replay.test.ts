import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { RECORDER_MAX_MS, TARGET_JITTER_RMS_MM, TARGET_PLACED_SHARE, TARGET_ROTATION_P99_DEG, TARGET_SCALE_SPREAD } from '../../shared/fit-constants';
import { RateMeter } from '../../src/fit/FitDebug';
import {
  LandmarkRecorder, parseRecording, percentile, recordingFileName, recordingJson, replay, type ReplayResult,
} from '../../src/fit/recorder';
import { handednessFlip, fastMove, halfTurnRollFlip, lossOf400ms, sequences, slowMove, stillWrist } from '../fixtures/fit-sequence';

/**
 * The replay of landmark sequences through the tracker, the side lock and the anchor (R46, R75): the four stability metrics of the
 * synthetic sequences, printed after the run. They stand in for the user's own recordings (decision 13), which are never committed;
 * the replay of a real recording is skipped unless FIT_RECORDING names a file.
 */

const reports: { name: string; result: ReplayResult }[] = [];
const run = (name: string, frames: Parameters<typeof replay>[0]): ReplayResult => {
  const result = replay(frames);
  reports.push({ name, result });
  return result;
};
const fixed = (value: number | null, digits: number, unit = ''): string => (value === null ? '-' : `${value.toFixed(digits)}${unit}`);

afterAll(() => {
  const lines = reports.map(({ name, result }) => [
    name.padEnd(18),
    `placed ${fixed(result.placedShare === null ? null : result.placedShare * 100, 1, ' %').padStart(8)}`,
    `p99 rotation ${fixed(result.rotationP99Deg, 2, ' deg').padStart(10)}`,
    `jitter ${fixed(result.jitterRmsMm, 2, ' mm').padStart(8)}`,
    `scale spread ${fixed(result.scaleSpread === null ? null : result.scaleSpread * 100, 2, ' %').padStart(8)}`,
    `still ${fixed(result.stillMs / 1000, 1, ' s')}`,
  ].join('  '));
  console.log(`\nbody-fit stability on synthetic sequences (R75 targets: placed >= ${TARGET_PLACED_SHARE * 100} %, p99 rotation <= ${TARGET_ROTATION_P99_DEG} deg, `
    + `jitter <= ${TARGET_JITTER_RMS_MM} mm, scale spread <= ${TARGET_SCALE_SPREAD * 100} %)\n${lines.join('\n')}\n`);
});

describe('stability on synthetic noisy sequences (R75)', () => {
  it('a still wrist: placed on every frame, steady, with a steady scale over a 10 second hold', () => {
    const result = run('still wrist', stillWrist());
    expect(result.handFrames).toBe(108);
    expect(result.placedShare!).toBeGreaterThanOrEqual(TARGET_PLACED_SHARE);
    expect(result.rotationP99Deg!).toBeLessThanOrEqual(TARGET_ROTATION_P99_DEG);
    expect(result.jitterRmsMm!).toBeLessThanOrEqual(TARGET_JITTER_RMS_MM);
    expect(result.stillMs).toBeGreaterThanOrEqual(10_000);
    expect(result.scaleSpread!).toBeLessThanOrEqual(TARGET_SCALE_SPREAD);
  });

  it('a slow move and a fast move keep the object on the hand without large turns', () => {
    for (const [name, frames] of [['slow move', slowMove()], ['fast move', fastMove()]] as const) {
      const result = run(name, frames);
      expect(result.placedShare!, name).toBeGreaterThanOrEqual(TARGET_PLACED_SHARE);
      expect(result.rotationP99Deg!, name).toBeLessThanOrEqual(TARGET_ROTATION_P99_DEG);
    }
  });

  it('a 400 ms loss is held: the object stays and the hand frames around it are placed', () => {
    const result = run('400 ms loss', lossOf400ms());
    expect(result.placedShare!).toBeGreaterThanOrEqual(TARGET_PLACED_SHARE);
    expect(result.rotationP99Deg!).toBeLessThanOrEqual(TARGET_ROTATION_P99_DEG);
    expect(result.jitterRmsMm!).toBeLessThanOrEqual(TARGET_JITTER_RMS_MM);
    // 0.4 s of 8 s has no hand: the frames without a hand are not counted, and nothing was lost in between.
    expect(result.handFrames).toBeLessThan(result.frames);
  });

  it('a flipping handedness label does not change the side or turn the object', () => {
    const result = run('handedness flip', handednessFlip());
    expect(result.placedShare!).toBeGreaterThanOrEqual(TARGET_PLACED_SHARE);
    expect(result.rotationP99Deg!).toBeLessThanOrEqual(TARGET_ROTATION_P99_DEG);
    expect(result.jitterRmsMm!).toBeLessThanOrEqual(TARGET_JITTER_RMS_MM);
  });

  it('a half-turn roll flip is rejected: no rotation near 180 degrees', () => {
    const result = run('half-turn flip', halfTurnRollFlip());
    expect(result.placedShare!).toBeGreaterThanOrEqual(TARGET_PLACED_SHARE);
    expect(result.rotationP99Deg!).toBeLessThanOrEqual(TARGET_ROTATION_P99_DEG);
    expect(result.jitterRmsMm!).toBeLessThanOrEqual(TARGET_JITTER_RMS_MM);
  });

  it('replays every named sequence without a failure and reports four finite numbers where they apply', () => {
    for (const [name, make] of Object.entries(sequences)) {
      const result = replay(make());
      expect(Number.isFinite(result.placedShare!), name).toBe(true);
      expect(Number.isFinite(result.rotationP99Deg!), name).toBe(true);
    }
  });

  it('the same sequence gives the same numbers (the generator is seeded)', () => {
    expect(replay(stillWrist())).toEqual(replay(stillWrist()));
    expect(replay(stillWrist({ seed: 1 })).jitterRmsMm).not.toBe(replay(stillWrist({ seed: 2 })).jitterRmsMm);
  });

  it('a replay of an empty or handless recording says so with nulls', () => {
    expect(replay([])).toMatchObject({ frames: 0, handFrames: 0, placedShare: null, rotationP99Deg: null, jitterRmsMm: null, scaleSpread: null });
    const none = replay(lossOf400ms().map(frame => ({ ...frame, hands: [] })));
    expect(none.placedShare).toBeNull();
  });
});

describe('the recorder (R46)', () => {
  const frame = (t: number) => ({
    capturedAt: t, width: 480, height: 480,
    hands: [{ points: [{ x: 0.123456789, y: 0.5, z: 0, visibility: 1 }], world: [{ x: 0.01234567, y: 0, z: 0 }], side: 'left' as const }],
    body: [{ x: 0.2, y: 0.3, z: 0 }],
  });

  it('keeps landmarks only, rounded, while it records', () => {
    const recorder = new LandmarkRecorder();
    recorder.push(frame(0));
    expect(recorder.count).toBe(0);
    recorder.start();
    expect(recorder.recording).toBe(true);
    recorder.push({ ...frame(10), mask: { size: 1 } } as never);
    recorder.push(frame(20));
    expect(recorder.count).toBe(2);
    const frames = recorder.stop();
    expect(recorder.recording).toBe(false);
    expect(frames).toHaveLength(2);
    expect(frames[0]!.hands[0]!.points[0]!.x).toBe(0.12346);
    // Nothing but landmarks and times is in a recorded frame: no mask, no image, no luma.
    expect(Object.keys(frames[0]!).sort()).toEqual(['body', 'hands', 'height', 't', 'width']);
    expect(Object.keys(frames[0]!.hands[0]!).sort()).toEqual(['points', 'side', 'world']);
  });

  it('keeps at most five minutes', () => {
    const recorder = new LandmarkRecorder();
    recorder.start();
    for (let t = 0; t <= RECORDER_MAX_MS + 60_000; t += 10_000) recorder.push(frame(t));
    const frames = recorder.stop();
    expect(frames[frames.length - 1]!.t - frames[0]!.t).toBeLessThanOrEqual(RECORDER_MAX_MS);
    expect(frames[0]!.t).toBeGreaterThan(0);
  });

  it('writes and reads a file, and names it by the date', () => {
    const frames = stillWrist({ seconds: 2 });
    const back = parseRecording(recordingJson(frames));
    expect(back).toHaveLength(frames.length);
    expect(() => parseRecording('{"version":9,"frames":[]}')).toThrow();
    expect(recordingFileName(new Date(2026, 10, 28, 14, 5))).toBe('forgehand-fit-recording-20261128-1405.json');
  });

  it('a replay of a written and read sequence gives the same verdict as the original', () => {
    const original = replay(stillWrist());
    const back = replay(parseRecording(recordingJson(stillWrist())));
    expect(back.placedShare).toBe(original.placedShare);
    expect(back.jitterRmsMm!).toBeCloseTo(original.jitterRmsMm!, 1);
  });
});

describe('percentiles and the rate meter of the debug line', () => {
  it('takes the nearest-rank percentile', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.99)).toBe(10);
  });

  it('reports the median and the minimum of the session and the minimum of the measuring seconds', () => {
    const meter = new RateMeter();
    expect(meter.stats()).toBeNull();
    for (const rate of [9, 9.5, 8.8, 8.2]) meter.push(rate, false);
    expect(meter.stats()).toEqual({ median: 8.9, min: 8.2, burstMin: null });
    for (const rate of [6.1, 5.2, 5.9]) meter.push(rate, true);
    meter.push(null, true);
    expect(meter.stats()).toMatchObject({ min: 5.2, burstMin: 5.2 });
  });
});

describe('a real recording (the user\'s own, never committed)', () => {
  const path = process.env.FIT_RECORDING;
  it.skipIf(!path)('reports the four metrics of R75 for the file named by FIT_RECORDING', () => {
    const result = replay(parseRecording(readFileSync(path!, 'utf8')));
    console.log(`\nbody-fit recording ${path}: ${JSON.stringify(result)}\n`);
    expect(result.frames).toBeGreaterThan(0);
  });
});
