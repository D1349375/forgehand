import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app';
import type { HostingOptions } from '../../server/hosting';
import { DEPLOY_ERRORS } from '../../server/i18n/deploy';
import type { ModelProvider } from '../../server/provider';
import { demoModel } from '../../shared/demo';
import type { EditPlan } from '../../shared/edit';
import { sceneObject, workspaceOf } from './agent-fixtures';
/*
 * Hosting routes (deploy spec, R2 to R9). Every provider and voice call is a fake. The password, the key
 * and the user name below are placeholders that only these tests know, so a leak is easy to spot.
 */
const PASSWORD = 'PASSWORD-PLACEHOLDER-7531';
const KEY = 'sk-test-DEPLOY-KEY-0000';
const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\nOFFER-MARKER\r\n';
const ANSWER = 'v=0\r\no=- 9 9 IN IP4 127.0.0.1\r\nANSWER-MARKER\r\n';
const design = { status: 'ready', explanation: 'Test double', model: demoModel };
const battery = demoModel.parts.find(part => part.id === 'battery')!;
const recolor: EditPlan = {
  status: 'applied', explanation: 'Recoloured the battery.', name: null, summary: null, assumptions: null,
  operations: [{ op: 'upsert', partId: 'battery', part: { ...battery, color: '#2563eb' } }],
};
/** A provider fake: generate answers a design, run answers an edit plan. The agent route is never reached past its limit. */
function providerFake(overrides: { generate?: () => Promise<unknown> } = {}): ModelProvider {
  return {
    name: 'openai', configured: true, model: 'double',
    generate: overrides.generate ?? (async () => design),
    run: async () => recolor,
  } as unknown as ModelProvider;
}
const hostingWith = (extra: Partial<HostingOptions> = {}): HostingOptions => ({ host: '127.0.0.1', allowedOrigins: [], ...extra });
const generateBody = (requestId: string) => ({ prompt: 'a table', requestId });
const editBody = (requestId: string) => ({ instruction: 'bigger', requestId, model: demoModel, selectedPartIds: [] });
const agentBody = (requestId: string) => ({
  instruction: 'show the exploded view', requestId, workspace: workspaceOf(sceneObject('obj-1')),
  tryOn: false, cameraOn: false, history: [],
});
const answerReply = (): Response => new Response(
  JSON.stringify({ session: { id: 'live_123' }, transport: { type: 'webrtc', sdp: ANSWER } }),
  { status: 201, headers: { 'content-type': 'application/json' } },
);
const voiceFetcher = (async () => answerReply()) as unknown as typeof fetch;
const voiceApp = (hosting: HostingOptions) => createApp({ provider: providerFake(), voice: { apiKey: KEY, fetcher: voiceFetcher }, hosting });
let staticDir = '';
beforeAll(() => {
  staticDir = mkdtempSync(path.join(os.tmpdir(), 'forgehand-deploy-'));
  writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>FORGEHAND-INDEX-MARKER</title>');
});
afterAll(() => {
  rmSync(staticDir, { recursive: true, force: true });
});
describe('origin rules (deploy R2, R3)', () => {
  it('with no hosting setting: an unknown origin is rejected and loopback still works', async () => {
    const app = createApp({ provider: providerFake() });
    const rejected = await request(app).get('/api/status').set('Origin', 'https://forgehand-abcd.onrender.com');
    expect(rejected.status).toBe(403);
    expect(rejected.body.error.code).toBe('ORIGIN_REJECTED');
    expect((await request(app).get('/api/status').set('Origin', 'http://localhost:5173')).status).toBe(200);
    expect((await request(app).get('/api/status')).status).toBe(200);
  });
  it('accepts a listed origin and still rejects any other', async () => {
    const app = createApp({ provider: providerFake(), hosting: hostingWith({ allowedOrigins: ['https://forgehand-abcd.onrender.com'] }) });
    expect((await request(app).get('/api/status').set('Origin', 'https://forgehand-abcd.onrender.com')).status).toBe(200);
    expect((await request(app).get('/api/status').set('Origin', 'https://evil.example')).status).toBe(403);
    expect((await request(app).get('/api/status').set('Origin', 'http://forgehand-abcd.onrender.com')).status).toBe(403);
  });
});
describe('site password (deploy R4, R5, R6)', () => {
  const generate = vi.fn(async () => design);
  const app = () => createApp({
    provider: providerFake({ generate }),
    hosting: hostingWith({ host: '0.0.0.0', site: { user: 'judge', password: PASSWORD } }),
    staticDirectory: staticDir,
  });
  it('answers 401 with the Basic challenge when no credentials are sent', async () => {
    const response = await request(app()).get('/api/status');
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Basic realm="Forgehand", charset="UTF-8"');
    expect(response.text).not.toContain(PASSWORD);
  });
  it('answers 401 for a wrong password or a wrong user name', async () => {
    expect((await request(app()).get('/api/status').auth('judge', 'wrong')).status).toBe(401);
    expect((await request(app()).get('/api/status').auth('someone', PASSWORD)).status).toBe(401);
  });
  it('answers 200 for the right credentials, on an API route and on a static file', async () => {
    const server = app();
    const status = await request(server).get('/api/status').auth('judge', PASSWORD);
    expect(status.status).toBe(200);
    expect(status.body.configured).toBe(true);
    const page = await request(server).get('/index.html').auth('judge', PASSWORD);
    expect(page.status).toBe(200);
    expect(page.text).toContain('FORGEHAND-INDEX-MARKER');
    expect((await request(server).get('/index.html')).status).toBe(401);
  });
  it('answers GET /api/health with 200 and no credentials, without calling the provider', async () => {
    generate.mockClear();
    const response = await request(app()).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(response.headers['www-authenticate']).toBeUndefined();
    expect((await request(app()).post('/api/generate').send(generateBody('no-login'))).status).toBe(401);
    expect(generate).not.toHaveBeenCalled();
  });
  it('keeps the password out of the response bodies it reads', async () => {
    const response = await request(app()).post('/api/generate').auth('judge', 'wrong').send(generateBody('x'));
    expect(JSON.stringify(response.body) + response.text).not.toContain(PASSWORD);
  });
});
describe('model limit (deploy R7, R9, R10)', () => {
  it('counts generate, edit and agent together, and answers 429 in the request language', async () => {
    let now = new Date('2026-12-03T10:00:00Z');
    const app = createApp({ provider: providerFake(), hosting: hostingWith({ dailyModelLimit: 2 }), clock: () => now });
    expect((await request(app).post('/api/generate').send(generateBody('g1'))).status).toBe(200);
    expect((await request(app).post('/api/edit').send(editBody('e1'))).status).toBe(200);
    const agent = await request(app).post('/api/agent').send(agentBody('a1'));
    expect(agent.status).toBe(429);
    expect(agent.body.error.code).toBe('DAILY_LIMIT');
    expect(agent.body.error.message).toBe(DEPLOY_ERRORS['zh-TW'].DAILY_LIMIT);
    expect(agent.body.requestId).toBe('a1');
    const english = await request(app).post('/api/generate').set('Accept-Language', 'en-US,en;q=0.9').send(generateBody('g2'));
    expect(english.status).toBe(429);
    expect(english.body.error.code).toBe('DAILY_LIMIT');
    expect(english.body.error.message).toBe(DEPLOY_ERRORS.en.DAILY_LIMIT);
    expect(english.body.requestId).toBe('g2');
    now = new Date('2026-12-04T00:05:00Z');
    expect((await request(app).post('/api/generate').send(generateBody('g3'))).status).toBe(200);
  });
  it('does not count a request that fails validation', async () => {
    const app = createApp({ provider: providerFake(), hosting: hostingWith({ dailyModelLimit: 1 }) });
    expect((await request(app).post('/api/generate').send({ prompt: '', requestId: 'bad' })).status).toBe(400);
    expect((await request(app).post('/api/generate').send(generateBody('good'))).status).toBe(200);
    expect((await request(app).post('/api/generate').send(generateBody('over'))).status).toBe(429);
  });
  it('does not count a request turned away by the busy check', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const generate = vi.fn(async () => { await gate; return design; });
    const app = createApp({ provider: providerFake({ generate }), hosting: hostingWith({ dailyModelLimit: 4 }) });
    const pending = Promise.all(['p1', 'p2', 'p3'].map(id => request(app).post('/api/generate').send(generateBody(id))));
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(3));
    const busy = await request(app).post('/api/generate').send(generateBody('busy'));
    expect(busy.status).toBe(429);
    expect(busy.body.error.code).toBe('BUSY');
    release();
    await pending;
    // Three runs were counted and the busy request was not, so one more run is still allowed.
    expect((await request(app).post('/api/generate').send(generateBody('fourth'))).status).toBe(200);
    expect((await request(app).post('/api/generate').send(generateBody('fifth'))).body.error.code).toBe('DAILY_LIMIT');
  });
});
describe('voice limit (deploy R8, R9)', () => {
  it('counts sessions per UTC day and answers 429 in both languages', async () => {
    const app = voiceApp(hostingWith({ dailyVoiceLimit: 1 }));
    expect((await request(app).post('/api/voice/session').send({})).status).toBe(400);
    const first = await request(app).post('/api/voice/session').send({ sdp: OFFER });
    expect(first.status).toBe(200);
    const second = await request(app).post('/api/voice/session').send({ sdp: OFFER });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('DAILY_LIMIT');
    expect(second.body.error.message).toBe(DEPLOY_ERRORS['zh-TW'].DAILY_LIMIT);
    const english = await request(app).post('/api/voice/session').set('Accept-Language', 'en').send({ sdp: OFFER });
    expect(english.status).toBe(429);
    expect(english.body.error.message).toBe(DEPLOY_ERRORS.en.DAILY_LIMIT);
    expect(JSON.stringify(english.body)).not.toContain(KEY);
  });
  it('does not touch the model counter', async () => {
    const app = createApp({ provider: providerFake(), voice: { apiKey: KEY, fetcher: voiceFetcher }, hosting: hostingWith({ dailyVoiceLimit: 1, dailyModelLimit: 1 }) });
    expect((await request(app).post('/api/voice/session').send({ sdp: OFFER })).status).toBe(200);
    expect((await request(app).post('/api/generate').send(generateBody('still-allowed'))).status).toBe(200);
  });
});
