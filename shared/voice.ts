import { z } from 'zod';

/*
 * Voice constants (voice design section 3, requirement 38). Values marked as start values are
 * tuned by the real check. Only this file defines them; the server, the browser and the tests import them.
 */
export const VOICE_MODEL_DEFAULT = 'gpt-live-1.1';
/** US dollars per minute while inference runs. */
export const PRICE_ACTIVE_PER_MIN = 0.05;
/** US dollars per minute while inference is paused (WebRTC only). */
export const PRICE_STANDBY_PER_MIN = 0.02;
/** Seconds billed when a WebRTC session is created. The service credits them against the session duration. */
export const INIT_BILLED_S = 15;
/** Time limit for the upstream session creation (requirement 7). */
export const UPSTREAM_TIMEOUT_MS = 15_000;
/** Session creations accepted per minute (requirement 8). */
export const CREATE_RATE_PER_MIN = 6;
/** Largest accepted SDP offer, in UTF-8 bytes (requirement 4). */
export const SDP_MAX_BYTES = 32_768;
/** Browser: wait for `session.started` after the answer is applied. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** Browser: after this long the offer is sent with the ICE candidates gathered so far. */
export const ICE_GATHER_TIMEOUT_MS = 4_000;
/** Browser: wait for `session.closed` after `session.close` (requirement 11). */
export const CLOSE_WAIT_MS = 3_000;
/** Browser: quiet time in the input transcript that ends a request (requirement 12, start value). */
export const SETTLE_MS = 600;
/** Browser: longest wait after a delegation event before a request closes (start value). */
export const SETTLE_MAX_MS = 2_500;
/** Browser: longest request text, the same as the agent's instruction limit. */
export const REQUEST_MAX_CHARS = 4_000;
/** Browser: longest commentary, estimated in tokens (requirement 15). */
export const COMMENTARY_MAX_TOKENS = 450;
/** Browser: transcript deltas further apart than this start a new line (requirement 23). */
export const LINE_GAP_MS = 1_500;
/** Browser: most transcript lines kept in the panel (requirement 23). */
export const MAX_LINES = 40;
/** Browser: silence that stops the session (requirement 35). */
export const IDLE_STOP_MS = 120_000;
/** Browser: longest session (requirement 36). */
export const SESSION_CAP_MS = 600_000;
/** Browser: when the cap warning shows, before the cap. */
export const CAP_WARN_MS = 540_000;
/** Service idle timeout sent as `session.idle_timeout_s` (requirement 37). Confirmed on the live conversations guide. */
export const SERVICE_IDLE_TIMEOUT_S = 30;
/** Browser: a dropped peer or channel waits this long before it counts as lost (requirement 33). */
export const LOST_GRACE_MS = 5_000;
/** Browser: transcript rendering is batched at this interval (requirement 51). */
export const RENDER_BATCH_MS = 100;

/** Estimated cost in US dollars of active and standby seconds. The creation charge is credited against the
 * session duration, so it is not added again here. */
export function estimateCost(activeSeconds: number, standbySeconds: number): number {
  if (!Number.isFinite(activeSeconds) || !Number.isFinite(standbySeconds) || activeSeconds < 0 || standbySeconds < 0) {
    throw new RangeError('seconds must be finite and not negative');
  }
  return (activeSeconds / 60) * PRICE_ACTIVE_PER_MIN + (standbySeconds / 60) * PRICE_STANDBY_PER_MIN;
}

/** Error codes of the voice route (requirement 9). The browser maps the same codes in its own table. */
export const VOICE_ERROR_CODES = [
  'VOICE_NOT_CONFIGURED',
  'VOICE_NO_ACCESS',
  'VOICE_LIMIT',
  'VOICE_BUSY',
  'DAILY_LIMIT',
  'VOICE_UNAVAILABLE',
  'INVALID_REQUEST',
] as const;
export const VoiceErrorCodeSchema = z.enum(VOICE_ERROR_CODES);
export type VoiceErrorCode = z.infer<typeof VoiceErrorCodeSchema>;

/** HTTP status of each code. VOICE_UNAVAILABLE is 502 by default and 504 for a time-out (requirement 9). */
export const VOICE_ERROR_STATUS: Readonly<Record<VoiceErrorCode, number>> = {
  VOICE_NOT_CONFIGURED: 503,
  VOICE_NO_ACCESS: 403,
  VOICE_LIMIT: 429,
  VOICE_BUSY: 429,
  DAILY_LIMIT: 429,
  VOICE_UNAVAILABLE: 502,
  INVALID_REQUEST: 400,
};

const utf8Bytes = (text: string): number => new TextEncoder().encode(text).length;

/** An SDP offer or answer: starts with `v=0` (requirement 4). The request route also caps the size. */
export const SdpSchema = z.string().startsWith('v=0');

/** Body of `POST /api/voice/session`. Nothing else is accepted (requirement 4). */
export const VoiceSessionRequestSchema = z.strictObject({
  sdp: SdpSchema.refine(sdp => utf8Bytes(sdp) <= SDP_MAX_BYTES, { message: 'sdp too large' }),
});
export type VoiceSessionRequest = z.infer<typeof VoiceSessionRequestSchema>;

/** Answer of `POST /api/voice/session`: the SDP answer only (requirement 2). */
export const VoiceSessionResponseSchema = z.strictObject({ sdp: SdpSchema });
export type VoiceSessionResponse = z.infer<typeof VoiceSessionResponseSchema>;

/** Answer of `GET /api/voice/status`: no key, no account data (requirement 5). */
export const VoiceStatusSchema = z.strictObject({
  configured: z.boolean(),
  model: z.string().min(1),
});
export type VoiceStatus = z.infer<typeof VoiceStatusSchema>;

/** Every error body of the voice routes (requirement 9). */
export const VoiceErrorBodySchema = z.strictObject({
  error: z.strictObject({
    code: VoiceErrorCodeSchema,
    message: z.string().min(1),
  }),
});
export type VoiceErrorBody = z.infer<typeof VoiceErrorBodySchema>;
