import { BodySnapshotSchema, type BodySnapshot } from '../../shared/body';
import { derive, type FitState } from './store';
/**
 * The measurement of the worn object, as the agent request carries it while body fit is on (body-fit R65). Only numbers and
 * the choices that shape the fit: no image, mask, landmark or frame. The server recomputes the fit, so `fit` stays null.
 * Null when nothing is worn. Returns null too when the snapshot would not parse, so a bad value drops the field instead of
 * failing the run.
 */
export function bodySnapshotOf(state: FitState, wornId: string | null): BodySnapshot | null {
  if (wornId === null) return null;
  const parsed = BodySnapshotSchema.safeParse({
    anchor: 'wrist',
    objectId: wornId,
    wrist: derive(state).measurement,
    calibration: state.calibration,
    placement: state.placement,
    closure: state.closure,
    ring: state.ring,
    clearance: state.clearance,
    fit: null,
  });
  return parsed.success ? parsed.data : null;
}
