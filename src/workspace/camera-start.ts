import type { Lang } from '../../shared/i18n/lang';
import { APP_TEXT } from '../i18n/app';
/**
 * The camera start rules (english-ui decision of 2026-12-04, the hosted demo): which errors a retry can fix, how many tries
 * there are, when a request is superseded, and the message for each error name. No DOM here: the caller passes the open
 * function, the "still current" check, the release and the wait, so the tests need no browser and no timers.
 */
/** Tries in all: the first start and two retries. */
export const CAMERA_ATTEMPTS = 3;
/** Wait before each retry, so the browser or a loaded laptop can finish starting the camera. */
export const CAMERA_RETRY_WAIT_MS = 1000;
/**
 * The errors a retry can fix: `AbortError` ("Timeout starting video source", the camera did not start in time) and
 * `NotReadableError` (another program holds the camera for a moment). Every other error fails at once.
 */
const RETRYABLE: ReadonlySet<string> = new Set(['AbortError', 'NotReadableError']);
/** The name of an error from getUserMedia, or '' for anything else. The message is never read: it can name a device. */
export function cameraErrorName(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' ? name : '';
}
/** Whether a failed attempt (`attempt` counts from 1) is followed by another one. */
export function shouldRetryCamera(name: string, attempt: number): boolean {
  return attempt < CAMERA_ATTEMPTS && RETRYABLE.has(name);
}
/** The message for a camera that did not start, by error name, in `lang`. Unknown names get the generic sentence. */
export function cameraErrorText(name: string, lang: Lang): string {
  const text = APP_TEXT[lang].camera;
  if (name === 'NotAllowedError' || name === 'SecurityError') return text.denied;
  if (name === 'NotFoundError') return text.notFound;
  if (name === 'NotReadableError') return text.busy;
  if (name === 'AbortError') return text.timedOut;
  return text.failed;
}
/** The one console line of a final failure: the error name only, so the next diagnosis needs no extra script. */
export function cameraFailureLog(name: string): string {
  return `[camera] start failed: ${name || 'unknown'}`;
}
/** Returned instead of a stream when the request was replaced (cancelled, closed or started again). */
export const SUPERSEDED: unique symbol = Symbol('superseded');
export interface CameraRetryOptions<T> {
  /** True while this request is still the latest one. */
  isCurrent(): boolean;
  /** Releases a stream that arrived after the request was replaced. */
  release(value: T): void;
  /** Waits before a retry. */
  wait(ms: number): Promise<void>;
}
/**
 * Calls `open` until it succeeds, a non-retryable error happens, or the attempts run out. Resolves with the value, or with
 * `SUPERSEDED` as soon as the request is no longer current (no further attempt is made). Throws the last error when
 * every attempt failed.
 */
export async function openCameraWithRetry<T>(open: () => Promise<T>, options: CameraRetryOptions<T>): Promise<T | typeof SUPERSEDED> {
  for (let attempt = 1; ; attempt++) {
    try {
      const value = await open();
      if (!options.isCurrent()) {
        options.release(value);
        return SUPERSEDED;
      }
      return value;
    } catch (error) {
      if (!options.isCurrent()) return SUPERSEDED;
      if (!shouldRetryCamera(cameraErrorName(error), attempt)) throw error;
      await options.wait(CAMERA_RETRY_WAIT_MS);
      if (!options.isCurrent()) return SUPERSEDED;
    }
  }
}
