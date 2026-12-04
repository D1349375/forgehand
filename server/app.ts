import express, { type ErrorRequestHandler, type Response } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { applyEditPlan, DetailModeSchema, EditError, editErrorText, EditRequestSchema, validateEditPlan, type EditPlan, type EditResult } from '../shared/edit';
import { langFromHeader, type Lang } from '../shared/i18n/lang';
import { validateDesign, validateModel, type GenerationResult, type ModelSpec } from '../shared/model';
import { AgentRequestError, validateAgentRequest, type AgentRequest } from '../shared/agent';
import { createEmitter, setSseHeaders, type SseEmitter } from './agent-events';
import { runAgent } from './agent';
import { createOpenAIProvider, designTask, editTask, errorText, GenerationError, type ModelProvider } from './provider';
import { VoiceSessionRequestSchema } from '../shared/voice';
import { createVoiceService, VoiceError } from './voice';
import { VOICE_ERRORS } from './i18n/voice';
import { DEPLOY_ERRORS } from './i18n/deploy';
import { serverText, type ServerMessageKey } from './i18n/errors';
import { basicAuthAllows, createDailyCounter, DEFAULT_HOSTING, type HostingOptions } from './hosting';

const RequestSchema = z.strictObject({
  prompt: z.string().trim().min(1).max(4000),
  requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  /** Absent means concept mode and the plain provider.generate path (design-fidelity R20). */
  detail: DetailModeSchema.optional(),
});

export interface AppOptions {
  provider?: ModelProvider;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  terminationGraceMs?: number;
  staticDirectory?: string;
  /** Most model rounds one agent run may use (default 6). */
  agentMaxRounds?: number;
  /** Time limit for a whole agent run in ms (default 600000). `timeoutMs` bounds one model call only. */
  agentTotalTimeoutMs?: number;
  /** GPT-Live voice (voice spec). Without `apiKey` the voice routes answer "not configured"; other routes are unchanged. */
  voice?: { apiKey?: string; model?: string; fetcher?: typeof fetch };
  /** Hosting settings (deploy spec). Absent means loopback only, no password and no limits. */
  hosting?: HostingOptions;
  /** The clock of the daily limits. Tests replace it to move the UTC day. */
  clock?: () => Date;
}

/** The language of this request, set by the middleware of `createApp` from `Accept-Language` (english-ui R19). */
const requestLang = (res: Response): Lang => (res.locals.lang as Lang | undefined) ?? 'zh-TW';
/** A fixed server text for this request's language (R20). */
const say = (res: Response, key: ServerMessageKey): string => serverText({ key }, requestLang(res));

export function createApp(options: AppOptions = {}) {
  const provider = options.provider ?? createOpenAIProvider(options);
  const voice = createVoiceService(options.voice ?? {});
  const timeoutMs = options.timeoutMs ?? 180_000;
  const terminationGraceMs = options.terminationGraceMs ?? 22000;
  const agentMaxRounds = options.agentMaxRounds ?? 6;
  const agentTotalTimeoutMs = options.agentTotalTimeoutMs ?? 600_000;
  const hosting = options.hosting ?? DEFAULT_HOSTING;
  const allowedOrigins = new Set(hosting.allowedOrigins);
  const clock = options.clock ?? (() => new Date());
  const modelLimit = hosting.dailyModelLimit === undefined ? undefined : createDailyCounter(hosting.dailyModelLimit, clock);
  const voiceLimit = hosting.dailyVoiceLimit === undefined ? undefined : createDailyCounter(hosting.dailyVoiceLimit, clock);
  const app = express();
  app.disable('x-powered-by');
  // The language of the request, first so that every answer below, including rejections, uses it.
  // Only the first tag of the header is read, and the value is never echoed (english-ui R19).
  app.use((req, res, next) => {
    res.locals.lang = langFromHeader(req.get('accept-language'));
    next();
  });
  // Render's health check: no password, no origin check and no provider call (deploy R5).
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });
  // The site password covers every other request, the page and its assets included (deploy R4).
  const site = hosting.site;
  if (site) {
    app.use((req, res, next) => {
      if (basicAuthAllows(req.get('authorization'), site)) {
        next();
        return;
      }
      // This runs before the headers middleware below, so the 401 sets its own headers.
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('WWW-Authenticate', 'Basic realm="Forgehand", charset="UTF-8"');
      res.status(401).type('text/plain').send('Authentication required.');
    });
  }
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // A loopback-only app still must reject arbitrary websites using the local API.
    // Hosted builds also accept the origins listed in ALLOWED_ORIGINS (deploy R2).
    const origin = req.get('origin');
    if (origin) {
      try {
        const url = new URL(origin);
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (!['http:', 'https:'].includes(url.protocol) || (!loopback && !allowedOrigins.has(url.origin))) {
          res.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: say(res, 'ORIGIN_REJECTED_LOCAL') } });
          return;
        }
      } catch {
        res.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: say(res, 'ORIGIN_INVALID') } });
        return;
      }
    }
    next();
  });
  // Agent requests carry a whole workspace (up to 8 objects), so they get a larger limit.
  // This parser is mounted first: body-parser skips a body that is already read, so the
  // global 128 kB parser below does nothing for /api/agent.
  app.use('/api/agent', express.json({ limit: '512kb', strict: true }));
  // Edit requests carry the current model (up to 64 parts, roughly 25 kB).
  app.use(express.json({ limit: '128kb', strict: true }));
  app.get('/api/status', (_req, res) => {
    res.json({ configured: provider.configured, provider: provider.name, model: provider.model,
      ...(provider.statusText ? { reason: serverText(provider.statusText, requestLang(res)) } : {}) });
  });

  app.get('/api/voice/status', (_req, res) => {
    res.json(voice.status());
  });

  app.post('/api/voice/session', async (req, res) => {
    const lang = requestLang(res);
    const parsed = VoiceSessionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'INVALID_REQUEST', message: VOICE_ERRORS[lang].INVALID_REQUEST } });
      return;
    }
    if (voiceLimit && !voiceLimit.take()) {
      res.status(429).json({ error: { code: 'DAILY_LIMIT', message: DEPLOY_ERRORS[lang].DAILY_LIMIT } });
      return;
    }
    // The upstream call stops when the browser closes this request (voice requirement 7).
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableFinished) abort.abort(); });
    try {
      res.json(await voice.createSession(parsed.data.sdp, lang, abort.signal));
    } catch (error) {
      const safe = error instanceof VoiceError
        ? error
        : new VoiceError('VOICE_UNAVAILABLE', 502, VOICE_ERRORS[lang].VOICE_UNAVAILABLE);
      if (!res.destroyed) res.status(safe.status).json({ error: { code: safe.code, message: safe.message } });
    }
  });

  let activeRequests = 0;
  /** Counts one model run against DAILY_MODEL_LIMIT. Returns false after it has answered 429 (deploy R7, R9). */
  function admitModelRun(res: Response, requestId: string): boolean {
    if (!modelLimit || modelLimit.take()) return true;
    res.status(429).json({ error: { code: 'DAILY_LIMIT', message: DEPLOY_ERRORS[requestLang(res)].DAILY_LIMIT }, requestId });
    return false;
  }
  /**
   * Shared lifecycle for every model call: concurrency limit, client
   * disconnect, server timeout that waits for the provider to stop, and safe
   * error bodies. `work` returns the JSON body for a successful answer.
   */
  async function modelRoute(res: Response, requestId: string, work: (signal: AbortSignal, start: number) => Promise<unknown>) {
    if (activeRequests >= 3) {
      res.status(429).json({ error: { code: 'BUSY', message: say(res, 'BUSY') }, requestId });
      return;
    }
    if (!admitModelRun(res, requestId)) return;
    const start = performance.now();
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    res.on('close', disconnected);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let terminationTimer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    activeRequests++;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          // Keep the active slot until a real provider has stopped its process.
          // Only a provider that ignores cancellation reaches this final bound.
          terminationTimer = setTimeout(() => reject(new GenerationError('TIMEOUT',
            { key: 'MODEL_TIMEOUT' }, 504)), terminationGraceMs);
        }, timeoutMs);
      });
      const body = await Promise.race([work(controller.signal, start), timeout]);
      if (timedOut) throw new GenerationError('TIMEOUT', { key: 'MODEL_TIMEOUT' }, 504);
      if (!res.destroyed) res.json(body);
    } catch (error) {
      const safe = timedOut && !(error instanceof GenerationError && error.code === 'CLI_TERMINATION_FAILED')
        ? new GenerationError('TIMEOUT', { key: 'MODEL_TIMEOUT' }, 504)
        : error instanceof GenerationError ? error
        : new GenerationError('SERVICE_ERROR', { key: 'MODEL_SERVICE_ERROR' });
      if (!res.destroyed) res.status(safe.status).json({ error: { code: safe.code, message: errorText(safe, requestLang(res)) }, requestId });
    } finally {
      activeRequests--;
      clearTimeout(timer);
      clearTimeout(terminationTimer);
      res.off('close', disconnected);
    }
  }

  app.post('/api/generate', async (req, res) => {
    const parsed = RequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'INVALID_REQUEST', message: say(res, 'INVALID_REQUEST_GENERATE') } });
      return;
    }
    const { prompt, requestId, detail } = parsed.data;
    const lang = requestLang(res);
    await modelRoute(res, requestId, async (signal, start) => {
      // With a detail mode the design task carries it; a provider that only implements generate keeps that path.
      const raw = detail !== undefined && provider.run
        ? await provider.run(designTask(prompt, lang, { detail }), signal)
        : await provider.generate(prompt, signal, lang);
      let design;
      try { design = validateDesign(raw); }
      catch { throw new GenerationError('INVALID_MODEL', { key: 'MODEL_DATA_INVALID_KEEP' }); }
      const result: GenerationResult = { design, source: provider.name, model: provider.model,
        elapsedMs: Math.round(performance.now() - start), requestId };
      return result;
    });
  });

  app.post('/api/edit', async (req, res) => {
    const parsed = EditRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'INVALID_REQUEST', message: say(res, 'INVALID_REQUEST_EDIT') } });
      return;
    }
    const { instruction, requestId, selectedPartIds, detail } = parsed.data;
    const lang = requestLang(res);
    let model: ModelSpec;
    try { model = validateModel(parsed.data.model); }
    catch {
      res.status(400).json({ error: { code: 'INVALID_MODEL', message: say(res, 'MODEL_INVALID_CURRENT') }, requestId });
      return;
    }
    if (selectedPartIds.some(id => !model.parts.some(part => part.id === id))) {
      res.status(400).json({ error: { code: 'INVALID_SELECTION', message: say(res, 'SELECTION_NOT_IN_MODEL') }, requestId });
      return;
    }
    const run = provider.run?.bind(provider);
    if (!run) {
      res.status(501).json({ error: { code: 'EDIT_UNSUPPORTED', message: say(res, 'EDIT_UNSUPPORTED') }, requestId });
      return;
    }
    await modelRoute(res, requestId, async (signal, start) => {
      const plan = await run(editTask(model, instruction, selectedPartIds, lang, { detail }), signal);
      let checked: EditPlan;
      try {
        checked = validateEditPlan(plan);
        // Prove the plan applies to the model it was made for. The browser
        // re-applies it to its latest model and handles conflicts itself.
        if (checked.status === 'applied') applyEditPlan(model, checked);
      } catch (error) {
        // An EditError carries a fixed table text for its reason, shown after the fixed sentence (as edit_design does).
        // Any other error (for example a Zod error) shows the fixed sentence only: validator text is never shown (R46).
        if (error instanceof EditError) {
          throw new GenerationError('INVALID_EDIT', { key: 'EDIT_INVALID_REASON', params: { reason: editErrorText({ code: error.code, params: error.params }, lang) } });
        }
        throw new GenerationError('INVALID_EDIT', { key: 'EDIT_INVALID_RESULT' });
      }
      const result: EditResult = { plan: checked, source: provider.name, model: provider.model,
        elapsedMs: Math.round(performance.now() - start), requestId };
      return result;
    });
  });

  /**
   * Lifecycle for an agent run, mirroring `modelRoute`: it holds an active slot,
   * turns a client disconnect into `controller.abort()`, and releases the slot
   * only after `runAgent` has settled (the provider has stopped). The one
   * exception is a provider that ignores cancellation: `terminationGraceMs`
   * after the total-run timeout, it ends the stream with a sanitized timeout
   * error and releases the slot. `runAgent` emits every terminal event itself;
   * the route only adds this bound and a backstop for an unexpected throw.
   * Request checks (400, 429) are plain JSON and happen before this is called.
   */
  async function agentRoute(res: Response, work: (signal: AbortSignal, emit: SseEmitter['emit']) => Promise<void>) {
    setSseHeaders(res);
    const stream = createEmitter(res);
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    res.on('close', disconnected);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    activeRequests++;
    try {
      const unresponsive = new Promise<'unresponsive'>(resolve => {
        timer = setTimeout(() => { graceTimer = setTimeout(() => resolve('unresponsive'), terminationGraceMs); }, agentTotalTimeoutMs);
      });
      const outcome = await Promise.race([work(controller.signal, stream.emit).then(() => 'settled' as const), unresponsive]);
      if (outcome === 'unresponsive') {
        controller.abort();
        stream.emit('error', { message: say(res, 'AGENT_TIMEOUT') });
        stream.emit('done', {});
      }
    } catch {
      // runAgent handles its own failures; this is only a backstop for an unexpected throw.
      stream.emit('error', { message: say(res, 'AGENT_SERVICE_ERROR') });
      stream.emit('done', {});
    } finally {
      activeRequests--;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      res.off('close', disconnected);
      stream.close();
    }
  }

  app.post('/api/agent', async (req, res) => {
    let agentRequest: AgentRequest;
    try { agentRequest = validateAgentRequest(req.body); }
    catch (error) {
      if (error instanceof AgentRequestError) {
        const requestId = (req.body as { requestId: string }).requestId;
        res.status(400).json({ error: { code: error.code, message: say(res, 'AGENT_INVALID_WORKSPACE') }, requestId });
        return;
      }
      res.status(400).json({ error: { code: 'INVALID_REQUEST', message: say(res, 'INVALID_REQUEST_AGENT') } });
      return;
    }
    if (activeRequests >= 3) {
      res.status(429).json({ error: { code: 'BUSY', message: say(res, 'BUSY') }, requestId: agentRequest.requestId });
      return;
    }
    if (!admitModelRun(res, agentRequest.requestId)) return;
    await agentRoute(res, (signal, emit) =>
      runAgent(provider, agentRequest, { maxRounds: agentMaxRounds, totalTimeoutMs: agentTotalTimeoutMs, lang: requestLang(res) }, emit, signal));
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: say(res, 'NOT_FOUND') } }));
  if (options.staticDirectory) {
    app.use(express.static(path.resolve(options.staticDirectory)));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.resolve(options.staticDirectory!, 'index.html')));
  }
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    const tooLarge = (error as { type?: string }).type === 'entity.too.large';
    res.status(tooLarge ? 413 : 400).json({ error: { code: tooLarge ? 'REQUEST_TOO_LARGE' : 'INVALID_JSON',
      message: say(res, tooLarge ? 'REQUEST_TOO_LARGE' : 'INVALID_JSON') } });
  };
  app.use(errorHandler);
  return app;
}
