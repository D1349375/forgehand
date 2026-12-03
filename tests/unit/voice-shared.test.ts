import { describe, expect, it } from 'vitest';
import {
  CAP_WARN_MS,
  CREATE_RATE_PER_MIN,
  IDLE_STOP_MS,
  PRICE_ACTIVE_PER_MIN,
  PRICE_STANDBY_PER_MIN,
  SDP_MAX_BYTES,
  SERVICE_IDLE_TIMEOUT_S,
  SESSION_CAP_MS,
  SETTLE_MAX_MS,
  SETTLE_MS,
  UPSTREAM_TIMEOUT_MS,
  VOICE_ERROR_CODES,
  VOICE_ERROR_STATUS,
  VOICE_MODEL_DEFAULT,
  VoiceSessionRequestSchema,
  VoiceSessionResponseSchema,
  VoiceStatusSchema,
  VoiceErrorBodySchema,
  estimateCost,
} from '../../shared/voice';

const offer = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';

describe('voice request schema (requirement 4)', () => {
  it('accepts an SDP offer that starts with v=0', () => {
    expect(VoiceSessionRequestSchema.safeParse({ sdp: offer }).success).toBe(true);
  });

  it.each([
    ['a missing sdp', {}],
    ['an sdp that does not start with v=0', { sdp: 'o=- 1 2 IN IP4 127.0.0.1' }],
    ['an empty sdp', { sdp: '' }],
    ['an extra field', { sdp: offer, model: 'other' }],
    ['a non-string sdp', { sdp: 42 }],
  ])('rejects %s', (_label, body) => {
    expect(VoiceSessionRequestSchema.safeParse(body).success).toBe(false);
  });

  it('rejects an offer over 32 kB', () => {
    const tooBig = 'v=0' + 'a'.repeat(SDP_MAX_BYTES);
    expect(VoiceSessionRequestSchema.safeParse({ sdp: tooBig }).success).toBe(false);
  });

  it('counts the limit in UTF-8 bytes, not characters', () => {
    // 3 bytes per character: the text is below the limit in characters but above it in bytes.
    const chars = Math.floor(SDP_MAX_BYTES / 3) + 10;
    const sdp = 'v=0' + '\u4e2d'.repeat(chars);
    expect(sdp.length).toBeLessThan(SDP_MAX_BYTES);
    expect(VoiceSessionRequestSchema.safeParse({ sdp }).success).toBe(false);
  });
});

describe('voice response, status and error schemas', () => {
  it('accepts the answer with only sdp', () => {
    expect(VoiceSessionResponseSchema.safeParse({ sdp: offer }).success).toBe(true);
    expect(VoiceSessionResponseSchema.safeParse({ sdp: offer, id: 'live_1' }).success).toBe(false);
  });

  it('accepts a status with configured and model only', () => {
    expect(VoiceStatusSchema.safeParse({ configured: true, model: VOICE_MODEL_DEFAULT }).success).toBe(true);
    expect(VoiceStatusSchema.safeParse({ configured: true, model: VOICE_MODEL_DEFAULT, key: 'x' }).success).toBe(false);
  });

  it('accepts only the listed error codes', () => {
    const body = { error: { code: 'VOICE_BUSY', message: 'Try again.' } };
    expect(VoiceErrorBodySchema.safeParse(body).success).toBe(true);
    expect(VoiceErrorBodySchema.safeParse({ error: { code: 'MADE_UP', message: 'x' } }).success).toBe(false);
  });

  it('gives every error code a status', () => {
    expect(Object.keys(VOICE_ERROR_STATUS).sort()).toEqual([...VOICE_ERROR_CODES].sort());
    expect(VOICE_ERROR_STATUS.VOICE_NOT_CONFIGURED).toBe(503);
    expect(VOICE_ERROR_STATUS.INVALID_REQUEST).toBe(400);
  });
});

describe('estimateCost', () => {
  it('prices active and standby seconds per minute', () => {
    expect(estimateCost(60, 0)).toBeCloseTo(PRICE_ACTIVE_PER_MIN, 10);
    expect(estimateCost(0, 60)).toBeCloseTo(PRICE_STANDBY_PER_MIN, 10);
    expect(estimateCost(180, 120)).toBeCloseTo(3 * 0.05 + 2 * 0.02, 10);
  });

  it('gives the demo estimate of about $0.15 for three active minutes', () => {
    expect(estimateCost(180, 0)).toBeCloseTo(0.15, 10);
  });

  it('gives zero for no time', () => {
    expect(estimateCost(0, 0)).toBe(0);
  });

  it('rejects negative or non-finite seconds', () => {
    expect(() => estimateCost(-1, 0)).toThrow(RangeError);
    expect(() => estimateCost(0, Number.NaN)).toThrow(RangeError);
    expect(() => estimateCost(Number.POSITIVE_INFINITY, 0)).toThrow(RangeError);
  });
});

describe('voice constants', () => {
  it('keeps the timings in the order the design needs', () => {
    expect(SETTLE_MAX_MS).toBeGreaterThan(SETTLE_MS);
    expect(SESSION_CAP_MS).toBeGreaterThan(IDLE_STOP_MS);
    expect(CAP_WARN_MS).toBeLessThan(SESSION_CAP_MS);
  });

  it('keeps the service limits from the requirements', () => {
    expect(UPSTREAM_TIMEOUT_MS).toBe(15_000);
    expect(CREATE_RATE_PER_MIN).toBe(6);
    expect(SDP_MAX_BYTES).toBe(32_768);
    expect(SERVICE_IDLE_TIMEOUT_S).toBe(30);
    expect(VOICE_MODEL_DEFAULT).toBe('gpt-live-1.1');
  });
});
