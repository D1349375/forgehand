import { z } from 'zod';
import type { Lang } from '../shared/i18n/lang';
import {
  CREATE_RATE_PER_MIN,
  SERVICE_IDLE_TIMEOUT_S,
  UPSTREAM_TIMEOUT_MS,
  VOICE_ERROR_STATUS,
  VOICE_MODEL_DEFAULT,
  type VoiceErrorCode,
  type VoiceSessionResponse,
  type VoiceStatus,
} from '../shared/voice';
import { VOICE_ERRORS } from './i18n/voice';
import { voiceInstructions } from './voice-instructions';

const UPSTREAM_URL = 'https://api.openai.com/v1/live/sessions';
const RATE_WINDOW_MS = 60_000;

/** The part of the service answer that is read. Other fields are dropped, including the session id. */
const UpstreamAnswerSchema = z.object({
  session: z.object({ id: z.string().min(1) }),
  transport: z.object({
    type: z.literal('webrtc'),
    sdp: z.string().startsWith('v=0'),
  }),
});

/** An error the route can send. It carries a code and a status only; the message is a sentence from the table. */
export class VoiceError extends Error {
  readonly code: VoiceErrorCode;
  readonly status: number;

  constructor(code: VoiceErrorCode, status: number, message: string) {
    super(message);
    this.name = 'VoiceError';
    this.code = code;
    this.status = status;
  }
}

export interface VoiceServiceOptions {
  apiKey?: string;
  model?: string;
  fetcher?: typeof fetch;
  /** Clock in milliseconds, injected by tests for the per-minute guard. */
  now?: () => number;
  /** Time limit for the upstream call; the default is the 15-second limit of requirement 7. */
  timeoutMs?: number;
}

export interface VoiceService {
  status(): VoiceStatus;
  /** Turns the browser's SDP offer into the SDP answer. `signal` aborts the upstream call. */
  createSession(sdp: string, lang: Lang, signal?: AbortSignal): Promise<VoiceSessionResponse>;
}

/**
 * The voice service (voice design section 2). It holds the key, builds the session object, makes the one
 * upstream call and validates the answer. It never logs and never puts the key, the SDP or an upstream
 * body into an error, so the route cannot leak them.
 */
export function createVoiceService(options: VoiceServiceOptions = {}): VoiceService {
  const key = options.apiKey?.trim() || undefined;
  const model = options.model?.trim() || VOICE_MODEL_DEFAULT;
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;

  /** At most one creation in flight (requirement 8). */
  let inFlight = false;
  /** Start times of accepted creations in the last minute (requirement 8). */
  const accepted: number[] = [];

  // DAILY_LIMIT is answered by the route from the deploy texts, never raised here.
  const fail = (code: Exclude<VoiceErrorCode, 'DAILY_LIMIT'>, lang: Lang, status: number = VOICE_ERROR_STATUS[code]): VoiceError =>
    new VoiceError(code, status, VOICE_ERRORS[lang][code]);

  async function upstream(sdp: string, lang: Lang, signal: AbortSignal | undefined): Promise<VoiceSessionResponse> {
    const timeout = AbortSignal.timeout(timeoutMs);
    // A time-out is a 504; every other upstream failure is a 502 (requirement 9).
    const unavailable = (): VoiceError => fail('VOICE_UNAVAILABLE', lang, timeout.aborted ? 504 : 502);
    let response: Response;
    try {
      response = await fetcher(UPSTREAM_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session: {
            model,
            instructions: voiceInstructions(lang),
            delegation: { type: 'client' },
            store: false,
            idle_timeout_s: SERVICE_IDLE_TIMEOUT_S,
          },
          transport: { type: 'webrtc', sdp },
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      throw unavailable();
    }

    if (!response.ok) {
      // The body is not read, so nothing from the upstream error reaches the caller.
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 401) throw fail('VOICE_NOT_CONFIGURED', lang);
      if (response.status === 403 || response.status === 404) throw fail('VOICE_NO_ACCESS', lang);
      if (response.status === 429) throw fail('VOICE_LIMIT', lang);
      throw unavailable();
    }

    let answer: z.infer<typeof UpstreamAnswerSchema>;
    try {
      answer = UpstreamAnswerSchema.parse(await response.json());
    } catch {
      throw unavailable();
    }
    return { sdp: answer.transport.sdp };
  }

  return {
    status: () => ({ configured: key !== undefined, model }),

    async createSession(sdp, lang, signal) {
      if (!key) throw fail('VOICE_NOT_CONFIGURED', lang);
      if (inFlight) throw fail('VOICE_BUSY', lang);
      const at = now();
      while (accepted.length > 0 && accepted[0]! <= at - RATE_WINDOW_MS) accepted.shift();
      if (accepted.length >= CREATE_RATE_PER_MIN) throw fail('VOICE_BUSY', lang);
      accepted.push(at);

      inFlight = true;
      try {
        return await upstream(sdp, lang, signal);
      } finally {
        inFlight = false;
      }
    },
  };
}
