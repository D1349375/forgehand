import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app';
import type { ModelProvider } from '../../server/provider';
import { VOICE_ERRORS } from '../../server/i18n/voice';
import { createVoiceService } from '../../server/voice';
import { VOICE_MODEL_DEFAULT } from '../../shared/voice';

/*
 * Voice server route (voice requirements 2 to 9). No real service is called: every test injects a fake
 * `fetcher`. The key below is a placeholder that only these tests know, so a leak of it is easy to spot.
 */
const KEY = 'sk-test-VOICE-KEY-0000';
const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nOFFER-MARKER\r\n';
const ANSWER = 'v=0\r\no=- 9 9 IN IP4 127.0.0.1\r\nANSWER-MARKER\r\n';
const UPSTREAM_DETAIL = 'UPSTREAM-DETAIL-TEXT';

type Call = { url: string; init: RequestInit };

/** A fake `fetch` that records every call and answers with `reply`. */
function fakeFetch(reply: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return reply(call);
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const answerReply = (): Response => new Response(
  JSON.stringify({ session: { id: 'live_123' }, transport: { type: 'webrtc', sdp: ANSWER } }),
  { status: 201, headers: { 'content-type': 'application/json' } },
);

const errorReply = (status: number): Response => new Response(
  `${UPSTREAM_DETAIL} ${KEY} ${OFFER}`, { status, headers: { 'content-type': 'text/plain' } },
);

/** A provider stub. The voice routes never use it. */
const stubProvider: ModelProvider = {
  name: 'openai',
  configured: false,
  model: 'unused',
  generate: async () => { throw new Error('the design provider is not used in these tests'); },
};

const appWith = (voice: { apiKey?: string; model?: string; fetcher?: typeof fetch }) =>
  createApp({ provider: stubProvider, voice });

const postSession = (app: ReturnType<typeof createApp>, sdp: string = OFFER, headers: Record<string, string> = {}) =>
  request(app).post('/api/voice/session').set(headers).send({ sdp });

const consoleSpies: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    consoleSpies.push(vi.spyOn(console, method).mockImplementation(() => undefined));
  }
});

afterEach(() => {
  consoleSpies.length = 0;
  vi.restoreAllMocks();
});

describe('GET /api/voice/status (requirement 5)', () => {
  it('says not configured when no key is set, and shows no secret', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const response = await request(appWith({ fetcher })).get('/api/voice/status');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ configured: false, model: VOICE_MODEL_DEFAULT });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(calls).toHaveLength(0);
  });

  it('says configured with the key set, without showing the key', async () => {
    const response = await request(appWith({ apiKey: KEY })).get('/api/voice/status');
    expect(response.body).toEqual({ configured: true, model: VOICE_MODEL_DEFAULT });
    expect(JSON.stringify(response.body)).not.toContain(KEY);
    expect(JSON.stringify(response.headers)).not.toContain(KEY);
  });

  it('reports VOICE_MODEL when it is set', async () => {
    const response = await request(appWith({ apiKey: KEY, model: 'gpt-live-test' })).get('/api/voice/status');
    expect(response.body.model).toBe('gpt-live-test');
  });
});

describe('POST /api/voice/session, the upstream request (requirements 2, 3, 6)', () => {
  it('sends the SDP offer with the key, and the session settings built by the server', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.status).toBe(200);

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe('https://api.openai.com/v1/live/sessions');
    expect(call!.init.method).toBe('POST');
    expect((call!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);

    const body = JSON.parse(String(call!.init.body)) as Record<string, any>;
    expect(body.session.model).toBe(VOICE_MODEL_DEFAULT);
    expect(typeof body.session.instructions).toBe('string');
    expect(body.session.instructions.length).toBeGreaterThan(0);
    expect(body.session.delegation).toEqual({ type: 'client' });
    expect(body.session.store).toBe(false);
    expect(body.session.idle_timeout_s).toBe(30);
    expect(body.transport).toEqual({ type: 'webrtc', sdp: OFFER });
  });

  it('sends no client_event_id, audio format or voice, and no delegation timing', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    await postSession(appWith({ apiKey: KEY, fetcher }));
    const text = String(calls[0]!.init.body);
    expect(text).not.toContain('client_event_id');
    expect(text).not.toContain('acknowledgement_delay_ms');
    expect(text).not.toContain('audio');
    const body = JSON.parse(text) as { session: Record<string, unknown> };
    expect(body.session).not.toHaveProperty('audio');
    expect(body.session).not.toHaveProperty('id');
  });

  it('returns only the SDP answer, without the session id', async () => {
    const { fetcher } = fakeFetch(answerReply);
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.body).toEqual({ sdp: ANSWER });
    expect(response.text).not.toContain('live_123');
  });

  it('writes the English instruction line for an English request and the Chinese one otherwise', async () => {
    const english = fakeFetch(answerReply);
    await postSession(appWith({ apiKey: KEY, fetcher: english.fetcher }), OFFER, { 'Accept-Language': 'en-US,en;q=0.9' });
    expect(JSON.parse(String(english.calls[0]!.init.body)).session.instructions).toContain('shown in English');

    const chinese = fakeFetch(answerReply);
    await postSession(appWith({ apiKey: KEY, fetcher: chinese.fetcher }));
    expect(JSON.parse(String(chinese.calls[0]!.init.body)).session.instructions).toContain('Traditional Chinese');
  });
});

describe('POST /api/voice/session, request validation (requirement 4)', () => {
  it.each([
    ['no sdp', {}],
    ['an sdp that does not start with v=0', { sdp: 'o=- 1 2 IN IP4 127.0.0.1' }],
    ['an extra field', { sdp: OFFER, model: 'other' }],
    ['an sdp over 32 kB', { sdp: `v=0${'a'.repeat(32_768)}` }],
  ])('answers 400 INVALID_REQUEST for %s, without calling the service', async (_label, body) => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const response = await request(appWith({ apiKey: KEY, fetcher })).post('/api/voice/session')
      .set('Accept-Language', 'en').send(body);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
    expect(response.body.error.message).toBe(VOICE_ERRORS.en.INVALID_REQUEST);
    expect(calls).toHaveLength(0);
  });
});

describe('POST /api/voice/session, status mapping (requirement 9)', () => {
  it('answers 503 VOICE_NOT_CONFIGURED without a key, and calls nothing', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const response = await postSession(appWith({ fetcher }));
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('VOICE_NOT_CONFIGURED');
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['401 from the service', 401, 503, 'VOICE_NOT_CONFIGURED'],
    ['403 from the service', 403, 403, 'VOICE_NO_ACCESS'],
    ['404 from the service', 404, 403, 'VOICE_NO_ACCESS'],
    ['429 from the service', 429, 429, 'VOICE_LIMIT'],
    ['500 from the service', 500, 502, 'VOICE_UNAVAILABLE'],
    ['400 from the service', 400, 502, 'VOICE_UNAVAILABLE'],
  ])('maps %s to %i %s', async (_label, upstreamStatus, status, code) => {
    const { fetcher } = fakeFetch(() => errorReply(upstreamStatus));
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.status).toBe(status);
    expect(response.body.error.code).toBe(code);
  });

  it('answers 502 VOICE_UNAVAILABLE when the network fails', async () => {
    const { fetcher } = fakeFetch(() => { throw new TypeError('fetch failed'); });
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('VOICE_UNAVAILABLE');
  });

  it.each([
    ['a WebSocket answer', { session: { id: 'x' }, transport: { type: 'websocket', sdp: ANSWER } }],
    ['an answer without a session id', { transport: { type: 'webrtc', sdp: ANSWER } }],
    ['an answer whose sdp is not an offer', { session: { id: 'x' }, transport: { type: 'webrtc', sdp: 'no' } }],
  ])('answers 502 VOICE_UNAVAILABLE for %s', async (_label, answer) => {
    const { fetcher } = fakeFetch(() => new Response(JSON.stringify(answer), { status: 201 }));
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('VOICE_UNAVAILABLE');
  });

  it('answers 502 VOICE_UNAVAILABLE when the answer is not JSON', async () => {
    const { fetcher } = fakeFetch(() => new Response('not json', { status: 201 }));
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(response.status).toBe(502);
  });

  it('answers 504 when the upstream call runs past its time limit', async () => {
    const service = createVoiceService({
      apiKey: KEY,
      timeoutMs: 20,
      fetcher: ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch,
    });
    await expect(service.createSession(OFFER, 'en')).rejects.toMatchObject({ code: 'VOICE_UNAVAILABLE', status: 504 });
  });

  it('gives the message of the request language', async () => {
    const { fetcher } = fakeFetch(() => errorReply(403));
    const english = await postSession(appWith({ apiKey: KEY, fetcher }), OFFER, { 'Accept-Language': 'en' });
    expect(english.body.error.message).toBe(VOICE_ERRORS.en.VOICE_NO_ACCESS);
    const chinese = await postSession(appWith({ apiKey: KEY, fetcher }));
    expect(chinese.body.error.message).toBe(VOICE_ERRORS['zh-TW'].VOICE_NO_ACCESS);
  });
});

describe('POST /api/voice/session, cost guard (requirement 8)', () => {
  it('accepts six creations a minute and refuses the seventh', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const app = appWith({ apiKey: KEY, fetcher });
    for (let i = 0; i < 6; i += 1) {
      expect((await postSession(app)).status).toBe(200);
    }
    const seventh = await postSession(app);
    expect(seventh.status).toBe(429);
    expect(seventh.body.error.code).toBe('VOICE_BUSY');
    expect(calls).toHaveLength(6);
  });

  it('refuses a second creation while one is in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let started!: () => void;
    const startedSignal = new Promise<void>(resolve => { started = resolve; });
    const { fetcher, calls } = fakeFetch(async () => { started(); await gate; return answerReply(); });
    const app = appWith({ apiKey: KEY, fetcher });

    const first = postSession(app).then(response => response);
    await startedSignal;
    const second = await postSession(app);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('VOICE_BUSY');
    expect(calls).toHaveLength(1);

    release();
    expect((await first).status).toBe(200);
  });

  it('accepts again once the minute has passed', async () => {
    let at = 0;
    const { fetcher } = fakeFetch(answerReply);
    const service = createVoiceService({ apiKey: KEY, fetcher, now: () => at });
    for (let i = 0; i < 6; i += 1) await service.createSession(OFFER, 'en');
    await expect(service.createSession(OFFER, 'en')).rejects.toMatchObject({ code: 'VOICE_BUSY', status: 429 });
    at = 60_000;
    await expect(service.createSession(OFFER, 'en')).resolves.toEqual({ sdp: ANSWER });
  });

  it('does not count a request refused for a missing key', async () => {
    const { fetcher } = fakeFetch(answerReply);
    const noKey = createVoiceService({ fetcher, now: () => 0 });
    for (let i = 0; i < 7; i += 1) await expect(noKey.createSession(OFFER, 'en')).rejects.toMatchObject({ code: 'VOICE_NOT_CONFIGURED' });
    const withKey = createVoiceService({ apiKey: KEY, fetcher, now: () => 0 });
    await expect(withKey.createSession(OFFER, 'en')).resolves.toEqual({ sdp: ANSWER });
  });
});

describe('secrets and logs (requirements 2, 9, 48)', () => {
  const scenarios: Array<[string, () => ReturnType<typeof fakeFetch>]> = [
    ['success', () => fakeFetch(answerReply)],
    ['401', () => fakeFetch(() => errorReply(401))],
    ['403', () => fakeFetch(() => errorReply(403))],
    ['429', () => fakeFetch(() => errorReply(429))],
    ['500', () => fakeFetch(() => errorReply(500))],
    ['network failure', () => fakeFetch(() => { throw new TypeError(`fetch failed for ${KEY}`); })],
    ['bad answer', () => fakeFetch(() => new Response(`{"echo":"${KEY}"}`, { status: 201 }))],
  ];

  it.each(scenarios)('keeps the key, the SDP and upstream text out of the response and the logs: %s', async (_label, make) => {
    const { fetcher } = make();
    const response = await postSession(appWith({ apiKey: KEY, fetcher }));
    const everything = `${response.text}\n${JSON.stringify(response.headers)}`;
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain(UPSTREAM_DETAIL);
    expect(everything).not.toContain('OFFER-MARKER');
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });

  it('does not put the key in the status response or the logs', async () => {
    await request(appWith({ apiKey: KEY })).get('/api/voice/status');
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('origin check on the voice routes (requirement 8)', () => {
  it('refuses a website origin before the key is used', async () => {
    const { fetcher, calls } = fakeFetch(answerReply);
    const response = await postSession(appWith({ apiKey: KEY, fetcher }), OFFER, { Origin: 'https://example.com' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ORIGIN_REJECTED');
    expect(calls).toHaveLength(0);
  });

  it('accepts a local workbench origin', async () => {
    const { fetcher } = fakeFetch(answerReply);
    const response = await postSession(appWith({ apiKey: KEY, fetcher }), OFFER, { Origin: 'http://localhost:5173' });
    expect(response.status).toBe(200);
  });
});
