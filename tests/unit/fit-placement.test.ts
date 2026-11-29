import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLACEMENT, type Placement } from '../../shared/body';
import { demoBracelet, demoBraceletModel } from '../../shared/demo-bracelet';
import { evaluateFit, armSection, bodyAngle, taperedArm } from '../../shared/fit';
import { DEFAULT_BAND_OFFSET_MM } from '../../shared/fit-constants';
import { innerProfile, modelParts, ringFrame, sliceOffsets } from '../../shared/fit-geometry';
import { DEMO_TEXT } from '../../shared/i18n/demo-bracelet';
import { bodySign, bodyToView, clampPlacement, objectToRingMm, pictureSide, ringKind, ringPointToBody, ringToBody, trueSide, wornObjects } from '../../src/fit/placement';
import { createFitStore } from '../../src/fit/store';
import { bandWithCase, noRing, openCuff, tubeBand } from '../fixtures/fit-bracelet';
import { seeded } from '../fixtures/fit-sequence';
import { rotatedPair } from '../fixtures/joint-workspace';

const rad = (deg: number) => deg * Math.PI / 180;
const ring = (angleDeg: number, mm: number, y = 0): Vector3 => new Vector3(mm * Math.sin(rad(angleDeg)), y, mm * Math.cos(rad(angleDeg)));

describe('ring frame to body frame (R30, R35)', () => {
  it('lays the ring along the forearm with its face to the back of the hand, 20 mm toward the elbow', () => {
    const matrix = ringToBody(DEFAULT_PLACEMENT);
    // The ring's axis points to the elbow, which is body -Y; its face is body +Z; ring x is body -X.
    expect(new Vector3(0, 1, 0).transformDirection(matrix).angleTo(new Vector3(0, -1, 0))).toBeLessThan(1e-9);
    expect(new Vector3(0, 0, 1).transformDirection(matrix).angleTo(new Vector3(0, 0, 1))).toBeLessThan(1e-9);
    expect(new Vector3(1, 0, 0).transformDirection(matrix).angleTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-9);
    const centre = new Vector3().applyMatrix4(matrix);
    expect(centre.x).toBeCloseTo(0, 9);
    expect(centre.y).toBeCloseTo(-DEFAULT_BAND_OFFSET_MM, 9);
    expect(centre.z).toBeCloseTo(0, 9);
    expect(matrix.determinant()).toBeCloseTo(1, 9);
  });

  it('slides along the arm toward the elbow for a positive position', () => {
    const slid = new Vector3().applyMatrix4(ringToBody({ ...DEFAULT_PLACEMENT, slideMm: 15 }));
    expect(slid.y).toBeCloseTo(-(DEFAULT_BAND_OFFSET_MM + 15), 9);
  });

  it('keeps the arm axis on the body axis for any tilt, roll and slide (the maths of design 6.2)', () => {
    const rng = seeded(21);
    for (let i = 0; i < 100; i++) {
      const placement: Placement = { slideMm: -40 + 100 * rng.next(), tiltDeg: -30 + 60 * rng.next(), rollDeg: -180 + 360 * rng.next() };
      const y = -9.5 + 19 * rng.next();
      // `armSection` puts the arm's centre at (0, y tan(tilt)) in (z, x) on the slice at ring position y, at arm position slide + y / cos(tilt).
      const centre = new Vector3(0, y, y * Math.tan(rad(placement.tiltDeg)));
      const body = ringPointToBody(centre, placement);
      expect(body.x).toBeCloseTo(0, 7);
      expect(body.z).toBeCloseTo(0, 7);
      expect(body.y).toBeCloseTo(-(DEFAULT_BAND_OFFSET_MM + placement.slideMm + y / Math.cos(rad(placement.tiltDeg))), 7);
    }
  });

  it('turns ring angle theta into the body angle sign * (theta + roll), for either arm (decision 10, the sign check)', () => {
    const rng = seeded(5);
    for (let i = 0; i < 200; i++) {
      const theta = 360 * rng.next();
      const roll = -180 + 360 * rng.next();
      for (const side of ['right', 'left'] as const) {
        const sign = bodySign(side);
        const point = ringPointToBody(ring(theta, 30), { slideMm: 0, tiltDeg: 0, rollDeg: roll });
        // Body angle: from the back of the hand (+Z) toward the thumb, which is body -X for the right arm and +X for the left arm.
        const thumb = side === 'right' ? -point.x : point.x;
        const measured = ((Math.atan2(thumb, point.z) * 180 / Math.PI) % 360 + 360) % 360;
        const expected = bodyAngle(theta, roll, sign);
        const gap = Math.abs(((measured - expected + 540) % 360) - 180);
        expect(gap).toBeLessThan(1e-6);
      }
    }
  });

  it('puts every point that armSection says is on the arm onto the body-frame ellipse (tilt alone, roll alone)', () => {
    const arm = taperedArm(60, 40, 0);
    const rng = seeded(8);
    for (const mode of ['tilt', 'roll'] as const) {
      for (let i = 0; i < 80; i++) {
        const placement: Placement = {
          slideMm: -20 + 60 * rng.next(), tiltDeg: mode === 'tilt' ? -30 + 60 * rng.next() : 0, rollDeg: mode === 'roll' ? -180 + 360 * rng.next() : 0,
        };
        const slices = [-8 + 16 * rng.next()];
        const angle = 360 * rng.next();
        const reach = armSection(arm, placement, slices, [angle])[0]![0]!;
        const body = ringPointToBody(ring(angle, reach, slices[0]!), placement);
        // A straight arm: width 60 along body X, thickness 40 along body Z.
        expect((body.x / 30) ** 2 + (body.z / 20) ** 2).toBeCloseTo(1, 6);
      }
    }
  });

  it('keeps armSection close to the 3D arm when tilt and roll are both set', () => {
    const arm = taperedArm(60, 40, 0);
    const placement: Placement = { slideMm: 10, tiltDeg: 20, rollDeg: 40 };
    let worst = 0;
    for (let angle = 0; angle < 360; angle += 15) {
      for (const y of [-8, 0, 8]) {
        const reach = armSection(arm, placement, [y], [angle])[0]![0]!;
        const body = ringPointToBody(ring(angle, reach, y), placement);
        // Distance from the body ellipse in millimetres, by the radial scale of the point.
        const level = Math.sqrt((body.x / 30) ** 2 + (body.z / 20) ** 2);
        worst = Math.max(worst, Math.abs(level - 1) * 25);
      }
    }
    // The slice of a rolled and tilted arm is only approximately a rotated ellipse (design 6.2); the model stays within a millimetre or two.
    expect(worst).toBeLessThan(2);
  });
});

describe('sides, the mirror and the range of a placement', () => {
  it('turns the arm in the picture into the user\'s arm when the picture is mirrored', () => {
    expect(trueSide('left', true)).toBe('right');
    expect(trueSide('left', false)).toBe('left');
    expect(pictureSide('right', true)).toBe('left');
    expect(bodySign('right')).toBe(1);
    expect(bodySign('left')).toBe(-1);
  });

  it('reflects the object in x when mirrored, and keeps it when not (R34)', () => {
    const anchor = { position: new Vector3(0.2, 0.1, 0), orientation: new Quaternion(), mmPerUnit: 800 };
    const plain = new Vector3(40, 0, 0).applyMatrix4(bodyToView(anchor, false));
    const mirrored = new Vector3(40, 0, 0).applyMatrix4(bodyToView(anchor, true));
    expect(plain.x).toBeCloseTo(0.2 + 40 / 800, 9);
    expect(mirrored.x).toBeCloseTo(0.2 - 40 / 800, 9);
    expect(bodyToView(anchor, true).determinant()).toBeLessThan(0);
    expect(bodyToView(anchor, false).determinant()).toBeGreaterThan(0);
  });

  it('brings every placement value into its range, and wraps the roll', () => {
    expect(clampPlacement({ slideMm: 500, tiltDeg: -90, rollDeg: 190 })).toEqual({ slideMm: 60, tiltDeg: -30, rollDeg: -170 });
    expect(clampPlacement({ slideMm: -500, tiltDeg: 90, rollDeg: -190 })).toEqual({ slideMm: -40, tiltDeg: 30, rollDeg: 170 });
    expect(clampPlacement({ slideMm: 3, tiltDeg: 4, rollDeg: 5 })).toEqual({ slideMm: 3, tiltDeg: 4, rollDeg: 5 });
  });
});

describe('the worn set and the ring of an object (R29, R47)', () => {
  it('wears the objects joined to the worn one, placed in its frame, like the parts of the fit', () => {
    const ws = rotatedPair({ joint: true, degrees: 30 });
    const worn = wornObjects(ws, 'a');
    expect(worn.map(entry => entry.objectId)).toEqual(['a', 'b']);
    expect(worn[0]!.matrix.equals(new Matrix4())).toBe(true);
    // In a's frame, b is one box width along a's own x, whatever the pair's turn in the workspace.
    const place = new Vector3().setFromMatrixPosition(worn[1]!.matrix);
    expect(place.x).toBeCloseTo(0.04, 4);
    expect(place.y).toBeCloseTo(0, 4);
    expect(place.z).toBeCloseTo(0, 4);
    expect(wornObjects(ws, 'missing')).toEqual([]);
    // Not joined: the object alone.
    expect(wornObjects(rotatedPair({ joint: false, degrees: 30 }), 'a').map(entry => entry.objectId)).toEqual(['a']);
  });

  it('tells a closed ring, an open ring and no ring apart', () => {
    expect(ringKind(tubeBand(), null)).toBe('closed');
    expect(ringKind(bandWithCase(), null)).toBe('closed');
    expect(ringKind(openCuff(), null)).toBe('open');
    expect(ringKind(noRing(), null)).toBe('none');
    expect(ringKind(demoBracelet, null)).toBe('closed');
  });
});

describe('the demo bracelet (decision 14)', () => {
  it('is a valid model with the text of its table in both languages', () => {
    expect(demoBracelet.name).toBe(DEMO_TEXT['zh-TW'].bracelet.name);
    expect(demoBraceletModel('en').name).toBe('Smart bracelet');
    expect(demoBracelet.parts.map(part => part.id)).toEqual(['band', 'case', 'battery', 'board', 'clasp']);
    expect(demoBracelet.parts.filter(part => part.role === 'interior').map(part => part.id)).toEqual(['battery', 'board']);
    expect(demoBracelet.parts.find(part => part.id === 'battery')!.parentId).toBe('case');
  });

  it('has a 62 by 48 mm hole, with the case on the face side', () => {
    const setup = ringFrame(demoBracelet, null)!;
    expect(setup.ringPartId).toBe('band');
    expect(setup.frame.z.angleTo(new Vector3(0, 0, 1))).toBeLessThan(1e-9);
    const inner = innerProfile(modelParts(demoBracelet), setup.frame, setup.halfWidthMm, { anglesDeg: [0, 90, 180, 270] });
    const row = inner.distanceMm[1]!;
    // Ring angle 0 is toward the face (z): the hole is 48 mm there (24 mm from the axis, the case does not enter the hole), and 62 mm across (31 mm).
    expect(row[0]).toBeCloseTo(24, 0);
    expect(row[1]).toBeCloseTo(31, 0);
    expect(row[2]).toBeCloseTo(24, 0);
    expect(row[3]).toBeCloseTo(31, 0);
    const toRing = objectToRingMm(setup.frame);
    expect(new Vector3(0, 0, 0).applyMatrix4(toRing).length()).toBeLessThan(1e-9);
  });

  it('is loose on a 150 mm wrist and presses on a 200 mm wrist, as the panel says (R51)', () => {
    const verdict = (tapeMm: number) => {
      const store = createFitStore();
      store.setTape('circumferenceMm', tapeMm);
      const wrist = store.derived().measurement!;
      return evaluateFit({ parts: demoBracelet, choice: null, wrist, placement: DEFAULT_PLACEMENT, closure: 'closed', clearanceMm: 13, sign: 1 }).analysis.summary;
    };
    expect(verdict(150).state).toBe('loose');
    expect(verdict(200).state).toBe('presses');
    // With the usual wrist shape (thickness 0.65 of the width) a 160 mm wrist is already 62 mm wide: it presses at the sides.
    expect(verdict(160).state).toBe('presses');
  });
});
