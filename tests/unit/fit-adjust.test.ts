import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT, type Placement } from '../../shared/body';
import { ADJUST_DEAD_ZONE_MM, ADJUST_REACH_MM, FIT_HOLD_MS, TILT_DEG_PER_MM } from '../../shared/fit-constants';
import { AdjustMachine, adjustLossMs, type AdjustAnchor, type AdjustOutput } from '../../src/fit/adjust';
import { TRACKING_LOSS_MS } from '../../src/hands/constants';
import { handSample } from '../../src/hands/mapping';
import type { HandSample } from '../../src/hands/types';
import { syntheticHand } from '../fixtures/synthetic-hand';

const VIEW = { left: 0, top: 0, width: 480, height: 480 };
const VIDEO = { width: 480, height: 480 };
/** The worn object in the middle of the view, the elbow straight down the screen, half a millimetre per pixel. */
const ANCHOR: AdjustAnchor = { centre: { x: 240, y: 240 }, elbowAxis: { x: 0, y: 1 }, mmPerPx: 0.5 };
const FRAME_MS = 55;

const pinchAt = (x: number, y: number, open = false): HandSample =>
  handSample(syntheticHand({ cursor: { x: x / 480, y: y / 480 }, pinchM: open ? 0.1 : 0.01, size: 0.25, side: 'left' }), VIEW, VIDEO)!;
const fistAt = (x: number, y: number, roll = 0): HandSample =>
  handSample(syntheticHand({ cursor: { x: x / 480, y: y / 480 }, pinchM: 0.1, size: 0.25, side: 'left', fist: true, roll }), VIEW, VIDEO)!;

/** Drives a machine with one hand per frame; the placement it returns is fed back in, as the page does through the store. */
function drive(frames: readonly (HandSample | null)[], options: { machine?: AdjustMachine; placement?: Placement; anchor?: AdjustAnchor | null; start?: number } = {}) {
  const machine = options.machine ?? new AdjustMachine();
  let placement = options.placement ?? DEFAULT_PLACEMENT;
  let now = options.start ?? 1000;
  let last: AdjustOutput = { placement: null, badge: null, phase: 'idle' };
  const phases: string[] = [];
  for (const hand of frames) {
    last = machine.step({ now, hand, anchor: options.anchor === undefined ? ANCHOR : options.anchor, placement });
    if (last.placement) placement = last.placement;
    phases.push(last.phase);
    now += FRAME_MS;
  }
  return { machine, placement, last, phases, now };
}

/** A pinch held at `from` for a while, moved to `to` in steps, then held there so that the cursor filter settles. */
function dragFrames(from: [number, number], to: [number, number], options: { hold?: number; steps?: number; settle?: number } = {}): HandSample[] {
  const { hold = 12, steps = 10, settle = 40 } = options;
  const frames: HandSample[] = [];
  for (let i = 0; i < hold; i++) frames.push(pinchAt(...from));
  for (let i = 1; i <= steps; i++) frames.push(pinchAt(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps));
  for (let i = 0; i < settle; i++) frames.push(pinchAt(...to));
  return frames;
}

describe('adjusting the placement with the other hand (R37 to R41)', () => {
  it('slides by the dragged distance in millimetres at the wrist scale', () => {
    // 60 pixels down the screen, toward the elbow, at 0.5 mm per pixel: 30 mm.
    const result = drive(dragFrames([250, 240], [250, 300]));
    expect(result.placement.slideMm).toBeGreaterThan(28);
    expect(result.placement.slideMm).toBeLessThan(31);
    expect(result.placement.tiltDeg).toBe(0);
    expect(result.placement.rollDeg).toBe(0);
    expect(result.last.badge).toEqual({ kind: 'slide', value: expect.any(Number) });
    expect(result.last.badge!.value).toBeCloseTo(result.placement.slideMm, 1);
    // 1 cm of hand motion along the arm moves it 1 cm.
    const toward = drive(dragFrames([250, 240], [250, 200]));
    expect(toward.placement.slideMm).toBeGreaterThan(-21);
    expect(toward.placement.slideMm).toBeLessThan(-18);
  });

  it('tilts by TILT_DEG_PER_MM degrees per millimetre across the arm', () => {
    // 40 pixels to the left of an arm that runs down the screen: 20 mm of drag across it.
    const result = drive(dragFrames([250, 240], [210, 240]));
    expect(result.placement.slideMm).toBe(0);
    expect(result.placement.tiltDeg).toBeGreaterThan(20 * TILT_DEG_PER_MM * 0.9);
    expect(result.placement.tiltDeg).toBeLessThan(20 * TILT_DEG_PER_MM * 1.05);
    expect(result.last.badge!.kind).toBe('tilt');
    const other = drive(dragFrames([250, 240], [290, 240]));
    expect(other.placement.tiltDeg).toBeLessThan(-20 * TILT_DEG_PER_MM * 0.9);
  });

  it('picks the direction in the first few millimetres: one drag is a slide or a tilt', () => {
    // Mostly along the arm: slide. The sideways wander afterwards does not tilt.
    const frames: HandSample[] = [];
    for (let i = 0; i < 12; i++) frames.push(pinchAt(250, 240));
    for (let i = 1; i <= 10; i++) frames.push(pinchAt(250, 240 + 5 * i));
    for (let i = 1; i <= 10; i++) frames.push(pinchAt(250 + 6 * i, 290));
    for (let i = 0; i < 40; i++) frames.push(pinchAt(310, 290));
    const result = drive(frames);
    expect(result.placement.slideMm).toBeGreaterThan(20);
    expect(result.placement.tiltDeg).toBe(0);
  });

  it('does nothing inside the dead zone', () => {
    // A little under ADJUST_DEAD_ZONE_MM, at 0.5 mm per pixel.
    const pixels = (ADJUST_DEAD_ZONE_MM - 1.5) / 0.5;
    const result = drive(dragFrames([250, 240], [250, 240 + pixels]));
    expect(result.placement).toEqual(DEFAULT_PLACEMENT);
    expect(result.last.phase).toBe('armed');
    expect(result.last.badge).toBeNull();
  });

  it('ignores a pinch that starts farther than ADJUST_REACH_MM from the object', () => {
    const away = ADJUST_REACH_MM / 0.5 + 30;
    const result = drive(dragFrames([240 + away, 240], [240 + away, 330]));
    expect(result.placement).toEqual(DEFAULT_PLACEMENT);
    expect(result.phases.every(phase => phase === 'idle')).toBe(true);
    // A pinch that starts within reach is taken, wherever it moves afterwards.
    const near = drive(dragFrames([240 + ADJUST_REACH_MM / 0.5 - 8, 240], [240 + ADJUST_REACH_MM / 0.5 - 8, 300]));
    expect(near.placement.slideMm).toBeGreaterThan(20);
  });

  it('keeps the value on release and does not move afterwards', () => {
    const dragged = drive(dragFrames([250, 240], [250, 300]));
    const placement = dragged.placement;
    const opened = drive([pinchAt(250, 300, true), pinchAt(250, 300, true), pinchAt(250, 300, true), pinchAt(250, 400, true), pinchAt(250, 420, true)],
      { machine: dragged.machine, placement, start: dragged.now });
    // The frames until the release is counted still follow the hand; after that nothing moves, wherever the hand goes.
    expect(opened.placement.slideMm).toBeCloseTo(placement.slideMm, 2);
    expect(opened.placement.tiltDeg).toBe(0);
    expect(opened.last.phase).toBe('idle');
    expect(opened.last.badge).toBeNull();
  });

  it('keeps the value when the adjusting hand is lost for longer than the tracking-loss time', () => {
    const dragged = drive(dragFrames([250, 240], [250, 280], { settle: 20 }));
    const missing = Math.ceil(TRACKING_LOSS_MS / FRAME_MS) + 3;
    const lost = drive(Array.from({ length: missing }, () => null), { machine: dragged.machine, placement: dragged.placement, start: dragged.now });
    expect(lost.placement).toEqual(dragged.placement);
    expect(lost.last.phase).toBe('idle');
    // The hand comes back far away and pinches: nothing was left running, so it is a new pinch out of reach.
    const back = drive(dragFrames([430, 440], [430, 460]), { machine: dragged.machine, placement: lost.placement, start: lost.now });
    expect(back.placement).toEqual(dragged.placement);
    expect(back.last.phase).toBe('idle');
  });

  it('ends the drag when the worn hand is lost, and keeps the value', () => {
    const dragged = drive(dragFrames([250, 240], [250, 280], { settle: 20 }));
    const missing = Math.ceil(TRACKING_LOSS_MS / FRAME_MS) + 3;
    const lost = drive(Array.from({ length: missing }, () => pinchAt(250, 280)), { machine: dragged.machine, placement: dragged.placement, anchor: null, start: dragged.now });
    expect(lost.placement).toEqual(dragged.placement);
    expect(lost.last.phase).toBe('idle');
  });

  it('a brief stall shorter than the loss window keeps the drag going, with no jump (reviewer decision, item 30)', () => {
    // The loss window of the page: FIT_HOLD_MS at a normal rate, two tracking intervals when they are longer.
    expect(adjustLossMs(null)).toBe(FIT_HOLD_MS);
    expect(adjustLossMs(100)).toBe(FIT_HOLD_MS);
    expect(adjustLossMs(400)).toBe(800);
    const machine = new AdjustMachine();
    const step = (now: number, hand: HandSample | null, placement: Placement) =>
      machine.step({ now, hand, anchor: ANCHOR, placement, lossMs: adjustLossMs(FRAME_MS) });
    // 40 pixels toward the elbow, half held: 20 mm.
    let placement = DEFAULT_PLACEMENT;
    let now = 1000;
    for (const hand of dragFrames([250, 240], [250, 280], { settle: 20 })) {
      const out = step(now, hand, placement);
      if (out.placement) placement = out.placement;
      now += FRAME_MS;
    }
    const before = placement.slideMm;
    expect(before).toBeGreaterThan(18);
    // No frame at all for 500 ms (longer than TRACKING_LOSS_MS, shorter than FIT_HOLD_MS): only ticks.
    for (let t = now; t < now + 500; t += 16) expect(machine.tick(t, adjustLossMs(FRAME_MS)).phase).toBe('slide');
    now += 500;
    // The same pinch comes back where it was and goes on 20 more pixels: about 10 mm more, and no extra jump.
    for (let i = 1; i <= 10; i++) { const out = step(now, pinchAt(250, 280 + 2 * i), placement); if (out.placement) placement = out.placement; now += FRAME_MS; }
    for (let i = 0; i < 40; i++) { const out = step(now, pinchAt(250, 300), placement); if (out.placement) placement = out.placement; expect(out.phase).toBe('slide'); now += FRAME_MS; }
    expect(placement.slideMm).toBeGreaterThan(before + 8);
    expect(placement.slideMm).toBeLessThan(before + 11);
    // A stall longer than the window still ends the drag and keeps the value.
    for (let t = now; t <= now + FIT_HOLD_MS + 50; t += 16) machine.tick(t, adjustLossMs(FRAME_MS));
    expect(machine.active).toBe(false);
  });

  it('keeps the slide inside its range', () => {
    const result = drive(dragFrames([250, 240], [250, 470], { settle: 60 }));
    expect(result.placement.slideMm).toBe(60);
  });

  it('turns by a fist twisted like a knob, one degree per degree, clockwise on the screen being positive', () => {
    const frames: HandSample[] = [];
    for (let i = 0; i < 12; i++) frames.push(fistAt(240, 240, 0));
    for (let degrees = 5; degrees <= 30; degrees += 5) frames.push(fistAt(240, 240, degrees));
    for (let i = 0; i < 6; i++) frames.push(fistAt(240, 240, 30));
    const result = drive(frames);
    expect(result.placement.rollDeg).toBeGreaterThan(28);
    expect(result.placement.rollDeg).toBeLessThan(32);
    expect(result.last.badge).toEqual({ kind: 'roll', value: expect.any(Number) });
    expect(result.last.badge!.value).toBeCloseTo(result.placement.rollDeg, 0);
    // The other way round is negative.
    const back: HandSample[] = [];
    for (let i = 0; i < 12; i++) back.push(fistAt(240, 240, 0));
    for (let degrees = -5; degrees >= -45; degrees -= 5) back.push(fistAt(240, 240, degrees));
    expect(drive(back).placement.rollDeg).toBeLessThan(-40);
  });

  it('adds a twist to the roll the object already has, and wraps the roll', () => {
    const frames: HandSample[] = [];
    for (let i = 0; i < 12; i++) frames.push(fistAt(240, 240, 0));
    for (let degrees = 10; degrees <= 60; degrees += 10) frames.push(fistAt(240, 240, degrees));
    const result = drive(frames, { placement: { ...DEFAULT_PLACEMENT, rollDeg: 150 } });
    // 150 + 60 = 210, which is -150 on the circle.
    expect(result.placement.rollDeg).toBeGreaterThan(-155);
    expect(result.placement.rollDeg).toBeLessThan(-145);
  });

  it('never reads the worn hand: with no other hand there is nothing to do', () => {
    const result = drive(Array.from({ length: 30 }, () => null));
    expect(result.placement).toEqual(DEFAULT_PLACEMENT);
    expect(result.phases.every(phase => phase === 'idle')).toBe(true);
  });
});
