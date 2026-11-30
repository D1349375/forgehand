import { LIGHT_MAX, LIGHT_MID, LIGHT_MIN, LIGHT_TAU_MS } from '../../shared/fit-constants';

/**
 * The light that follows the video (body fit design 9, R61). The worn object's lights are scaled by a factor that comes from the mean
 * luma of the wrist crop: `luma / LIGHT_MID`, kept between `LIGHT_MIN` and `LIGHT_MAX`, and smoothed with a first-order filter of time
 * constant `LIGHT_TAU_MS`, so a lamp switched on or off changes the object over about a second and a flicker does not show.
 */

/** The factor a steady luma (0..1) asks for. A value that is not a number gives the default light (1). */
export function lightTarget(luma: number): number {
  if (!Number.isFinite(luma)) return 1;
  return Math.min(LIGHT_MAX, Math.max(LIGHT_MIN, luma / LIGHT_MID));
}

/** The smoothed light factor. It starts at the first luma it sees (no ramp from 1 on the first frame) and then eases toward each new one. */
export class LightFollower {
  private value = 1;
  private started = false;
  private last: number | null = null;

  /** The current factor, 1 before any luma. */
  get factor(): number { return this.value; }

  /** Moves the factor toward `luma` (null: no luma yet or any more, the factor stays) at time `now` in milliseconds; returns it. */
  update(luma: number | null, now: number): number {
    const dt = this.last === null ? 0 : Math.max(0, now - this.last);
    this.last = now;
    if (luma === null || !Number.isFinite(luma)) return this.value;
    const target = lightTarget(luma);
    if (!this.started) {
      this.started = true;
      this.value = target;
    } else {
      this.value += (1 - Math.exp(-dt / LIGHT_TAU_MS)) * (target - this.value);
    }
    return this.value;
  }

  reset(): void {
    this.value = 1;
    this.started = false;
    this.last = null;
  }
}
