import { describe, expect, it, vi } from 'vitest';
import { workspaceSnapshot } from '../../server/agent';
import { runTool, type AgentWorkingState } from '../../server/agent-tools';
import type { ModelProvider } from '../../server/provider';
import { measurementLine } from '../../server/tools/fit-to-body';
import { StateChangeSchema, validateAgentRequest, type FitToBodyDetail } from '../../shared/agent';
import { BodySnapshotSchema, type BodySnapshot, type WristMeasurement } from '../../shared/body';
import { demoBracelet } from '../../shared/demo-bracelet';
import { applyWorkspaceChange } from '../../shared/workspace';
import { noRing, wristMeasurement } from '../fixtures/fit-bracelet';
import { noModel, sceneObject, stateOver, workspaceOf } from './agent-fixtures';

/**
 * body-fit Task 6a: `attach_to_body` and `fit_to_body` (requirements 63 to 68, 72). The model is never called:
 * the provider below fails the test if a tool calls it, and the resize path must not call it.
 */

const call = (tool: string, args: Record<string, unknown> = {}) => ({ tool, argsJson: JSON.stringify(args), reason: null });
const signal = new AbortController().signal;

/** A provider whose `run` must not be called; the local resize path needs no model. */
function noCallProvider() {
  const run = vi.fn(async () => {
    throw new Error('the model must not be called');
  });
  const provider = { name: 'openai', configured: true, model: 'fake-model', run } as unknown as ModelProvider;
  return { provider, run };
}

/** A 70 mm wide, 26 mm thick wrist whose circumference is the tape value 160 mm: the demo bracelet presses on it. */
const tapeWrist = (): WristMeasurement => ({
  ...wristMeasurement(70, 26, { source: 'tape' }),
  circumference: { mm: 160, source: 'tape', spreadMm: null },
});

const bodyOf = (wrist: WristMeasurement | null, overrides: Partial<BodySnapshot> = {}): BodySnapshot => BodySnapshotSchema.parse({
  anchor: 'wrist',
  objectId: 'obj-1',
  wrist,
  calibration: null,
  placement: { slideMm: 0, tiltDeg: 0, rollDeg: 0 },
  closure: 'closed',
  ring: null,
  clearance: { preset: 'comfort', mm: 13 },
  fit: null,
  ...overrides,
});

/** One object (the demo bracelet, active) with the body snapshot and the language of the request. */
function fitState(body: BodySnapshot | null, options: { lang?: 'zh-TW' | 'en'; cameraOn?: boolean; model?: Parameters<typeof sceneObject>[1] } = {}): AgentWorkingState {
  return {
    ...stateOver(workspaceOf(sceneObject('obj-1', options.model ?? demoBracelet)), { cameraOn: options.cameraOn ?? true }),
    body,
    lang: options.lang,
  };
}

describe('attach_to_body (body-fit R63, R64)', () => {
  it('asks the user to turn the camera on for the wrist, and never starts it', async () => {
    const state = fitState(null, { cameraOn: false });
    const result = await runTool(call('attach_to_body', { anchor: 'wrist' }), state, noCallProvider().provider, signal);
    expect(result.ok).toBe(false);
    expect(result.summary).toBe('請先開啟攝影機再試戴。');
    expect(result.stateChange).toBeNull();
    expect(state.cameraOn).toBe(false);
  });

  it('sets tryOn and the session field bodyFit with the worn object id, and the change parses as a StateChange', async () => {
    const result = await runTool(call('attach_to_body', { anchor: 'wrist' }), fitState(null), noCallProvider().provider, signal);
    expect(result.ok).toBe(true);
    expect(result.stateChange).toMatchObject({ tryOn: true, bodyFit: { anchor: 'wrist', objectId: 'obj-1' }, object: null });
    expect(() => StateChangeSchema.parse(result.stateChange)).not.toThrow();
  });

  it('takes the object off with anchor off, and bodyFit has no object id', async () => {
    const result = await runTool(call('attach_to_body', { anchor: 'off' }), fitState(null, { cameraOn: false }), noCallProvider().provider, signal);
    expect(result.ok).toBe(true);
    expect(result.stateChange).toMatchObject({ tryOn: false, bodyFit: { anchor: 'off', objectId: null } });
  });

  it('returns NO_MODEL for an empty workspace', async () => {
    const result = await runTool(call('attach_to_body', { anchor: 'wrist' }), noModel({ cameraOn: true }), noCallProvider().provider, signal);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatchObject({ code: 'NO_MODEL' });
  });

  it('returns UNKNOWN_OBJECT for an id that is not in the workspace', async () => {
    const result = await runTool(call('attach_to_body', { anchor: 'wrist', objectId: 'nope' }), fitState(null), noCallProvider().provider, signal);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatchObject({ code: 'UNKNOWN_OBJECT' });
  });
});

describe('fit_to_body (body-fit R66 to R68, decision 7)', () => {
  it('resizes the demo bracelet from presses to fits locally: no model call, one model change', async () => {
    const { provider, run } = noCallProvider();
    const state = fitState(bodyOf(tapeWrist()));
    const result = await runTool(call('fit_to_body'), state, provider, signal);
    expect(result.ok).toBe(true);
    expect(run).not.toHaveBeenCalled();
    const detail = result.detail as FitToBodyDetail;
    expect(detail.method).toBe('resize');
    // On this wrist the demo band presses on the sides and is loose on the face: the state is mixed.
    expect(detail.before.state).toBe('mixed');
    expect(detail.before.classes).toContain('r');
    expect(detail.after?.state).toBe('fits');
    expect(result.stateChange?.object).toMatchObject({ op: 'model', objectId: 'obj-1' });
    expect(() => StateChangeSchema.parse(result.stateChange)).not.toThrow();
  });

  it('is one undo step: applying the change gives a fitting ring, and running it again changes nothing', async () => {
    const { provider } = noCallProvider();
    const state = fitState(bodyOf(tapeWrist()));
    const first = await runTool(call('fit_to_body'), state, provider, signal);
    const after = applyWorkspaceChange(state.workspace, first.stateChange!).after;
    const second = await runTool(call('fit_to_body'), { ...state, workspace: after }, provider, signal);
    expect(second.ok).toBe(true);
    expect(second.stateChange).toBeNull();
    expect((second.detail as FitToBodyDetail).changes).toBe(0);
  });

  it('recomputes the fit: a browser claim that the fit is fine does not stop the resize', async () => {
    const claimed = bodyOf(tapeWrist(), {
      fit: {
        state: 'fits', innerMm: 200, wrist: { mm: 160, source: 'tape', spreadMm: null }, spareMm: 40, clearanceMm: 13,
        minGap: { mm: 5, angleDeg: 0 }, maxGap: { mm: 5, angleDeg: 0 }, classes: 'g'.repeat(72), openingDeg: null, openingAtDeg: null, ringPartId: 'band',
      },
    });
    const result = await runTool(call('fit_to_body'), fitState(claimed), noCallProvider().provider, signal);
    expect((result.detail as FitToBodyDetail).before.state).toBe('mixed');
    expect(result.stateChange?.object).toMatchObject({ op: 'model' });
  });

  it('gives the English result line when the request is in English', async () => {
    const result = await runTool(call('fit_to_body'), fitState(bodyOf(tapeWrist()), { lang: 'en' }), noCallProvider().provider, signal);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatch(/^Fitted: inside \d+(\.\d)? mm, wrist 160 mm \(tape measure\), spare \d+(\.\d)? mm \(comfortable\)\. Every angle fits\.$/i);
  });

  it('gives the Traditional Chinese result line in the default language', async () => {
    const result = await runTool(call('fit_to_body'), fitState(bodyOf(tapeWrist())), noCallProvider().provider, signal);
    expect(result.summary).toMatch(/^已調整：內圍 \d+(\.\d)? mm，手腕 160 mm（捲尺），餘量 \d+(\.\d)? mm（舒適）。全部角度合適。$/);
  });

  it('returns NO_MEASUREMENT when there is no body snapshot, or the snapshot has no wrist', async () => {
    const { provider, run } = noCallProvider();
    for (const state of [fitState(null), fitState(bodyOf(null))]) {
      const result = await runTool(call('fit_to_body'), state, provider, signal);
      expect(result.ok).toBe(false);
      expect(result.detail).toMatchObject({ code: 'NO_MEASUREMENT', message: '還沒有手腕尺寸。請先在試戴面板量測手腕或輸入捲尺數值。' });
      expect(result.stateChange).toBeNull();
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('returns NO_RING for an object that has no ring around the wrist', async () => {
    const state = fitState(bodyOf(tapeWrist()), { model: noRing() });
    const result = await runTool(call('fit_to_body'), state, noCallProvider().provider, signal);
    expect(result.ok).toBe(false);
    expect(result.detail).toMatchObject({ code: 'NO_RING' });
  });

  it('returns UNKNOWN_OBJECT for an id that is not in the workspace', async () => {
    const result = await runTool(call('fit_to_body', { objectId: 'nope' }), fitState(bodyOf(tapeWrist())), noCallProvider().provider, signal);
    expect(result.detail).toMatchObject({ code: 'UNKNOWN_OBJECT' });
  });

  it('takes the clearance preset or the number given, and the number wins', async () => {
    const snug = await runTool(call('fit_to_body', { clearance: 'snug' }), fitState(bodyOf(tapeWrist())), noCallProvider().provider, signal);
    expect((snug.detail as FitToBodyDetail).after?.clearanceMm).toBeCloseTo(6, 0);
    const custom = await runTool(call('fit_to_body', { clearance: 'snug', clearanceMm: 20 }), fitState(bodyOf(tapeWrist())), noCallProvider().provider, signal);
    expect((custom.detail as FitToBodyDetail).after?.clearanceMm).toBeCloseTo(20, 0);
  });
});

describe('the request carries the measurement (body-fit R65)', () => {
  it('passes the body snapshot through validateAgentRequest, and leaves it out when the request has none', () => {
    const base = { instruction: 'fit it', requestId: 'req-1', workspace: workspaceOf(sceneObject('obj-1', demoBracelet)), tryOn: true, cameraOn: true, history: [] };
    const body = bodyOf(tapeWrist());
    expect(validateAgentRequest({ ...base, body }).body).toEqual(body);
    expect(validateAgentRequest(base).body).toBeUndefined();
  });
});

describe('the measurement in the agent state (body-fit R65, R72)', () => {
  it('shows the wrist size with its source and the tight or loose angles, in both languages', () => {
    expect(measurementLine(fitState(bodyOf(tapeWrist())))).toMatch(/^量測：手腕 160 mm（捲尺），貼合度：餘量 -?\d+(\.\d)? mm/);
    expect(measurementLine(fitState(bodyOf(tapeWrist()), { lang: 'en' }))).toMatch(/^Measured: wrist 160 mm \(tape measure\), fit: spare -?\d+(\.\d)? mm/i);
  });

  it('is absent without a wrist measurement', () => {
    expect(measurementLine(fitState(null))).toBeNull();
    expect(measurementLine(fitState(bodyOf(null)))).toBeNull();
  });

  it('is part of the workspace snapshot the model sees each round', () => {
    expect(workspaceSnapshot(fitState(bodyOf(tapeWrist())))).toContain('量測：手腕 160 mm（捲尺）');
    expect(workspaceSnapshot(fitState(null))).not.toContain('量測：');
  });
});
