import { Matrix4, Vector3 } from 'three';
import { assemblyOf, objectMatrix } from '../../shared/assembly';
import { DEFAULT_PLACEMENT, type Placement, type RingChoice, type WristMeasurement } from '../../shared/body';
import { ellipsePerimeter } from '../../shared/ellipse';
import { evaluateFit } from '../../shared/fit';
import { DEFAULT_BAND_OFFSET_MM, SLIDE_MAX_MM, SLIDE_MIN_MM, TILT_MAX_DEG, TILT_MIN_DEG } from '../../shared/fit-constants';
import type { PartsInput, RingFrame } from '../../shared/fit-geometry';
import type { ModelSpec } from '../../shared/model';
import type { Workspace } from '../../shared/workspace';
import type { ArmSide } from '../try-on/arm-pose';
import type { AnchorFrame } from './anchor';

/**
 * Placement of the worn object on the wrist (body fit design 8.2). The chain, from the model to the picture:
 *
 *   object (metres, in the frame of the worn object)
 *     -> ring frame, in millimetres            `objectToRingMm`
 *     -> true body frame, in millimetres       `ringToBody` (default band position, slide, tilt, roll)
 *     -> the picture, in frame heights         `bodyToView` (mirror, scale, the anchor's pose)
 *
 * The true body frame has `Y` along the forearm toward the hand, `Z` toward the back of the hand and `X = Y cross Z`. The ring
 * frame has `y` along the ring axis toward the elbow, `z` toward the object's face and `x = y cross z`, so the default placement
 * turns the ring by half a turn about the body's Z axis: ring x is body -X, ring y is body -Y and ring z is body Z.
 */

const rad = (deg: number) => deg * Math.PI / 180;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The arm in the picture is the arm of the person in the picture: when the picture is mirrored, that is the user's other arm. */
export const trueSide = (pictureSide: ArmSide, mirrored: boolean): ArmSide =>
  mirrored ? (pictureSide === 'left' ? 'right' : 'left') : pictureSide;

/** The side in the picture of a true side; the same swap. */
export const pictureSide = trueSide;

/**
 * The `sign` of `bodyAngle` (shared/fit.ts): +1 when the ring's x axis points to the thumb side of the worn arm. Ring x is body -X, and the thumb of a
 * true right arm is at body -X (with `X = Y cross Z`, Z the back of the hand), so the sign is +1 for the right arm and -1 for the left.
 */
export const bodySign = (side: ArmSide): 1 | -1 => (side === 'right' ? 1 : -1);

/** The placement with every value inside its range (R35). */
export function clampPlacement(placement: Placement): Placement {
  return {
    slideMm: clamp(placement.slideMm, SLIDE_MIN_MM, SLIDE_MAX_MM),
    tiltDeg: clamp(placement.tiltDeg, TILT_MIN_DEG, TILT_MAX_DEG),
    // The roll is an angle: it wraps instead of stopping at a limit.
    rollDeg: ((placement.rollDeg + 180) % 360 + 360) % 360 - 180 || 0,
  };
}

/**
 * Ring frame (millimetres) to true body frame (millimetres). The ring centre sits `DEFAULT_BAND_OFFSET_MM + slide` from the wrist toward
 * the elbow. `tilt` turns the ring about its own x axis so that the arm axis, in ring coordinates `(0, cos t, sin t)`, becomes the body's
 * elbow-ward axis; `roll` turns the ring about its axis, so the ring direction `d(theta)` lands on `d(theta + roll)`: the body angle of
 * `theta` is `sign * (theta + roll)` (design 6.4 as corrected by decision 10, checked in `tests/unit/fit-placement.test.ts`).
 */
export function ringToBody(placement: Placement): Matrix4 {
  const move = new Matrix4().makeTranslation(0, -(DEFAULT_BAND_OFFSET_MM + placement.slideMm), 0);
  const base = new Matrix4().makeScale(-1, -1, 1);
  const roll = new Matrix4().makeRotationY(rad(placement.rollDeg));
  const tilt = new Matrix4().makeRotationX(rad(-placement.tiltDeg));
  return move.multiply(base).multiply(roll).multiply(tilt);
}

/** The ring frame as a matrix (ring to object, metres). */
export function ringFrameMatrix(frame: Pick<RingFrame, 'centre' | 'x' | 'y' | 'z'>): Matrix4 {
  return new Matrix4().makeBasis(frame.x, frame.y, frame.z).setPosition(frame.centre);
}

/** Object frame in metres to ring frame in millimetres. */
export function objectToRingMm(frame: Pick<RingFrame, 'centre' | 'x' | 'y' | 'z'>): Matrix4 {
  return new Matrix4().makeScale(1000, 1000, 1000).multiply(ringFrameMatrix(frame).invert());
}

/**
 * True body frame in millimetres to the picture's frame heights: the scale, the mirror when the picture is mirrored (a reflection:
 * `diag(-1, 1, 1)`, R34; the fit maths never sees it), and the anchor's pose. A reflection reverses triangle winding, so the materials
 * of a mirrored object are double sided.
 */
export function bodyToView(anchor: Pick<AnchorFrame, 'position' | 'orientation' | 'mmPerUnit'>, mirrored: boolean): Matrix4 {
  const pose = new Matrix4().compose(anchor.position, anchor.orientation, new Vector3(1, 1, 1));
  const scale = new Matrix4().makeScale(1 / anchor.mmPerUnit, 1 / anchor.mmPerUnit, 1 / anchor.mmPerUnit);
  const mirror = new Matrix4().makeScale(mirrored ? -1 : 1, 1, 1);
  return pose.multiply(scale).multiply(mirror);
}

// ---------------------------------------------------------------------------
// The worn set

/** One object of the worn assembly: its model and the matrix from its frame to the frame of the worn (root) object, in metres. */
export interface WornObject { objectId: string; model: ModelSpec; matrix: Matrix4 }

/**
 * The worn object and every object joined to it (`assemblyOf`), the others placed in the worn object's frame through their transforms,
 * as `wornParts` of `shared/fit-geometry.ts` does for the fit. The worn object comes first, with the identity matrix.
 */
export function wornObjects(ws: Pick<Workspace, 'objects' | 'joints'>, rootId: string): WornObject[] {
  const root = ws.objects.find(object => object.id === rootId);
  if (!root) return [];
  const toRoot = objectMatrix(root.transform).invert();
  const result: WornObject[] = [{ objectId: root.id, model: root.model, matrix: new Matrix4() }];
  for (const id of assemblyOf(ws, rootId)) {
    if (id === rootId) continue;
    const other = ws.objects.find(object => object.id === id);
    if (other) result.push({ objectId: other.id, model: other.model, matrix: new Matrix4().multiplyMatrices(toRoot, objectMatrix(other.transform)) });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Closed or open ring (R47)

export type RingKind = 'closed' | 'open' | 'none';

/** An average wrist, for what needs a wrist before any measurement: the ring kind, and the contact shadow of the worn view. */
export const PLACEHOLDER_WRIST: WristMeasurement = {
  side: 'right',
  width: { mm: 60, source: 'estimate', spreadMm: null },
  thickness: { mm: 40, source: 'estimate', spreadMm: null },
  circumference: { mm: ellipsePerimeter(30, 20), source: 'estimate', spreadMm: null },
  profile: [], passage: null, thicknessAssumed: true, cameraCircumferenceMm: null,
};

/**
 * What the object's ring is, independent of any wrist: `closed` (nothing opens it), `open` (an opening of at least `OPEN_GAP_DEG`) or `none`
 * (nothing surrounds an axis). Used to offer the passage step only for a closed ring (R21, R47).
 */
export function ringKind(parts: PartsInput, choice: RingChoice | null): RingKind {
  const { analysis } = evaluateFit({ parts, choice, wrist: PLACEHOLDER_WRIST, placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 });
  if (analysis.summary.state === 'no-ring') return 'none';
  return analysis.summary.openingDeg !== null ? 'open' : 'closed';
}

/** A point in the ring frame (millimetres) as a point in the true body frame (millimetres). */
export const ringPointToBody = (point: Vector3, placement: Placement): Vector3 => point.clone().applyMatrix4(ringToBody(placement));
