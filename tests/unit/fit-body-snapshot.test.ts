import { describe, expect, it } from 'vitest';
import { BodySnapshotSchema } from '../../shared/body';
import { bodySnapshotOf } from '../../src/fit/body-snapshot';
import { initialFitState, type FitState } from '../../src/fit/store';
/** A state with a measured wrist: a tape circumference of 160 mm, the default placement and clearance. */
const measuredState = (): FitState => ({
  ...initialFitState(),
  side: 'left',
  tape: { circumferenceMm: 160, widthMm: null, thicknessMm: null },
});
/** Every key name in a JSON value, at any depth. */
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach(item => keysOf(item, out));
  else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      out.push(key);
      keysOf(entry, out);
    }
  }
  return out;
}
describe('bodySnapshotOf (body-fit R65)', () => {
  it('is null without a worn object', () => {
    expect(bodySnapshotOf(measuredState(), null)).toBeNull();
    expect(bodySnapshotOf(initialFitState(), null)).toBeNull();
  });
  it('parses with BodySnapshotSchema and carries the wrist measurement, the worn object and the choices', () => {
    const snapshot = bodySnapshotOf(measuredState(), 'bracelet')!;
    expect(snapshot).not.toBeNull();
    expect(BodySnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot.anchor).toBe('wrist');
    expect(snapshot.objectId).toBe('bracelet');
    expect(snapshot.wrist).not.toBeNull();
    expect(snapshot.wrist!.side).toBe('left');
    expect(snapshot.wrist!.circumference.mm).toBeCloseTo(160, 6);
    expect(snapshot.placement).toEqual(measuredState().placement);
    expect(snapshot.closure).toBe('closed');
    expect(snapshot.clearance).toEqual(measuredState().clearance);
    expect(snapshot.calibration).toBeNull();
    expect(snapshot.ring).toBeNull();
  });
  it('has no image, mask, landmark, frame or video field at any depth', () => {
    const snapshot = bodySnapshotOf(measuredState(), 'bracelet');
    const keys = keysOf(JSON.parse(JSON.stringify(snapshot)));
    expect(keys.filter(key => /image|mask|landmark|frame|video|pixel|bitmap|segment/i.test(key))).toEqual([]);
  });
  it('leaves fit null: the server recomputes the fit from the numbers', () => {
    expect(bodySnapshotOf(measuredState(), 'bracelet')!.fit).toBeNull();
  });
  it('still gives the numbers without a measurement (a wrist not measured yet)', () => {
    const snapshot = bodySnapshotOf(initialFitState(), 'bracelet');
    expect(snapshot).not.toBeNull();
    expect(snapshot!.wrist).toBeNull();
    expect(BodySnapshotSchema.parse(snapshot)).toEqual(snapshot);
  });
});
