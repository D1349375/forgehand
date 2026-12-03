import { describe, expect, it } from 'vitest';
import {
  CAP_WARN_MS, CLOSE_WAIT_MS, IDLE_STOP_MS, LOST_GRACE_MS, SESSION_CAP_MS, SETTLE_MS,
} from '../../shared/voice';
import type { LiveEvent, LiveOutbound } from '../../shared/voice-events';
import { DEFAULT_TIMING, VoiceSession, type VoiceSessionDeps } from '../../src/voice/session';
import {
  INITIAL_VOICE_STATE, visibleStatus, voiceReducer, type VoiceState,
} from '../../src/voice/state';
import {
  VoiceStartError, type AgentRunOutcome, type LinkEvent, type Timers, type VoiceTransport,
} from '../../src/voice/transport';
import {
  cancelledCommentary, emptyCommentary, languageNote, replacedCommentary,
} from '../../src/voice/commentary';
/* ---------- fakes ---------- */
class FakeTimers implements Timers {
  private time = 0;
  private seq = 0;
  private readonly jobs = new Map<number, { at: number; callback: () => void }>();
  now(): number {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number): unknown {
    this.seq += 1;
    this.jobs.set(this.seq, { at: this.time + ms, callback });
    return this.seq;
  }
  clearTimeout(handle: unknown): void {
    this.jobs.delete(handle as number);
  }
  get pending(): number {
    return this.jobs.size;
  }
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let next: { id: number; at: number } | null = null;
      for (const [id, job] of this.jobs) {
        if (job.at <= end && (next === null || job.at < next.at || (job.at === next.at && id < next.id))) {
          next = { id, at: job.at };
        }
      }
      if (next === null) break;
      const job = this.jobs.get(next.id)!;
      this.jobs.delete(next.id);
      this.time = next.at;
      job.callback();
    }
    this.time = end;
  }
}
class FakeTransport implements VoiceTransport {
  startCalls = 0;
  startSignal: AbortSignal | null = null;
  closeCalls = 0;
  readonly sent: LiveOutbound[] = [];
  readonly mic: boolean[] = [];
  startImpl: (signal: AbortSignal) => Promise<void> = () => Promise.resolve();
  private readonly eventHandlers = new Set<(event: LiveEvent) => void>();
  private readonly linkHandlers = new Set<(link: LinkEvent) => void>();
  start(signal: AbortSignal): Promise<void> {
    this.startCalls += 1;
    this.startSignal = signal;
    return this.startImpl(signal);
  }
  send(event: LiveOutbound): void {
    this.sent.push(event);
  }
  setMicEnabled(enabled: boolean): void {
    this.mic.push(enabled);
  }
  async close(): Promise<void> {
    this.closeCalls += 1;
    this.eventHandlers.clear();
    this.linkHandlers.clear();
  }
  onEvent(handler: (event: LiveEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => {
      this.eventHandlers.delete(handler);
    };
  }
  onLink(handler: (link: LinkEvent) => void): () => void {
    this.linkHandlers.add(handler);
    return () => {
      this.linkHandlers.delete(handler);
    };
  }
  emit(event: LiveEvent): void {
    for (const handler of [...this.eventHandlers]) handler(event);
  }
  link(link: LinkEvent): void {
    for (const handler of [...this.linkHandlers]) handler(link);
  }
  get sentTypes(): string[] {
    return this.sent.map(event => event.type);
  }
}
interface PendingRun {
  text: string;
  signal: AbortSignal;
  finish(outcome: AgentRunOutcome): void;
}
interface Rig {
  session: VoiceSession;
  timers: FakeTimers;
  transports: FakeTransport[];
  runs: PendingRun[];
  setConfigured(value: boolean): void;
  canRun: { free: boolean };
  checkImpl: () => Promise<boolean>;
}
function setup(options: { deps?: Partial<VoiceSessionDeps>; checkImpl?: () => Promise<boolean> } = {}): Rig {
  const timers = new FakeTimers();
  const transports: FakeTransport[] = [];
  const runs: PendingRun[] = [];
  const canRun = { free: true };
  let configured = true;
  const rig: Rig = {
    session: undefined as unknown as VoiceSession,
    timers,
    transports,
    runs,
    setConfigured: value => {
      configured = value;
    },
    canRun,
    checkImpl: options.checkImpl ?? (async () => configured),
  };
  rig.session = new VoiceSession({
    createTransport: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
    runAgent: (text, signal) => new Promise<AgentRunOutcome>(resolve => {
      runs.push({ text, signal, finish: resolve });
    }),
    timers,
    checkConfigured: () => rig.checkImpl(),
    canRun: () => canRun.free,
    lang: 'en',
    ...options.deps,
  });
  return rig;
}
/** Lets pending promise continuations run. */
async function flush(): Promise<void> {
  for (let index = 0; index < 40; index++) await Promise.resolve();
}
const speak = (transport: FakeTransport, delta: string): void => {
  transport.emit({ type: 'session.input_transcript.delta', delta, startMs: null, endMs: null });
};
const delegate = (transport: FakeTransport, delegationId: string): void => {
  transport.emit({ type: 'session.delegation.created', delegationId, offsetMs: null });
};
const closedEvent = (usageSeconds: number | null, reason = 'close_requested'): LiveEvent => ({
  type: 'session.closed',
  reason,
  usageSeconds,
});
/** The transport is released: its close ran once, and no timer is left. */
function expectReleased(rig: Rig, transport: FakeTransport): void {
  expect(transport.closeCalls).toBeGreaterThan(0);
  expect(rig.timers.pending).toBe(0);
}
/** A live session with one transport. */
async function goLive(rig: Rig): Promise<FakeTransport> {
  await rig.session.start();
  expect(rig.session.getState().phase).toBe('live');
  return rig.transports[0]!;
}
const commentaries = (transport: FakeTransport) =>
  transport.sent.filter((event): event is Extract<LiveOutbound, { type: 'session.commentary.append' }> =>
    event.type === 'session.commentary.append');
/* ---------- start ---------- */
describe('session start (design section 5)', () => {
  it('goes live after the transport resolves, with the elapsed time running from zero', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    expect(transport.startCalls).toBe(1);
    expect(rig.session.getState()).toMatchObject({ phase: 'live', message: null, muted: false, usedS: null });
    rig.timers.advance(3000);
    await flush();
    expect(rig.session.getState().elapsedS).toBe(3);
  });
  it('does not create a transport when the server has no key (not_configured), so no microphone is asked for', async () => {
    const rig = setup();
    rig.setConfigured(false);
    await rig.session.start();
    expect(rig.transports).toHaveLength(0);
    expect(rig.session.getState()).toMatchObject({ phase: 'off', message: { kind: 'error', code: 'not_configured' } });
    expect(rig.timers.pending).toBe(0);
  });
  it('a failed status check is unavailable', async () => {
    const rig = setup({ checkImpl: async () => { throw new Error('offline'); } });
    await rig.session.start();
    expect(rig.session.getState().message).toEqual({ kind: 'error', code: 'unavailable' });
  });
  const startFailures = ['mic_denied', 'mic_missing', 'unsupported', 'no_access', 'limit', 'busy', 'connect_timeout', 'unavailable'] as const;
  for (const code of startFailures) {
    it(`a start failure (${code}) ends off with the code, and releases the transport`, async () => {
      const timers = new FakeTimers();
      const transport = new FakeTransport();
      transport.startImpl = () => Promise.reject(new VoiceStartError(code));
      const session = new VoiceSession({
        createTransport: () => transport,
        runAgent: async () => ({ status: 'cancelled' }),
        timers,
        checkConfigured: async () => true,
        lang: 'en',
      });
      await session.start();
      expect(session.getState()).toMatchObject({ phase: 'off', message: { kind: 'error', code } });
      expect(transport.closeCalls).toBeGreaterThan(0);
      expect(timers.pending).toBe(0);
    });
  }
  it('a start that fails with an unexpected error is unavailable', async () => {
    const transport = new FakeTransport();
    transport.startImpl = () => Promise.reject(new Error('boom'));
    const session = new VoiceSession({
      createTransport: () => transport,
      runAgent: async () => ({ status: 'cancelled' }),
      timers: new FakeTimers(),
      checkConfigured: async () => true,
      lang: 'en',
    });
    await session.start();
    expect(session.getState().message).toEqual({ kind: 'error', code: 'unavailable' });
  });
  it('a second start while a session is on does nothing', async () => {
    const rig = setup();
    await goLive(rig);
    await rig.session.start();
    expect(rig.transports).toHaveLength(1);
  });
  it('a start clears the transcript of the last session', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'hello');
    await rig.session.stop('page');
    expect(rig.session.getState().lines).toHaveLength(1);
    await rig.session.start();
    expect(rig.session.getState().lines).toEqual([]);
  });
});
/* ---------- requests and commentary ---------- */
describe('requests and commentary (requirements 10 to 16)', () => {
  it('the demo sentence goes through the detector and the agent, and the result goes back as commentary with the delegation id', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'a smart bracelet with a battery, ');
    speak(transport, 'a PCB and a haptic motor');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    expect(rig.runs).toHaveLength(1);
    expect(rig.runs[0]!.text).toBe('a smart bracelet with a battery, a PCB and a haptic motor');
    expect(rig.runs[0]!.signal.aborted).toBe(false);
    rig.runs[0]!.finish({ status: 'done', reply: 'Bracelet built with 3 parts.' });
    await flush();
    const sent = commentaries(transport);
    expect(sent).toEqual([{
      type: 'session.commentary.append',
      delegation_id: 'item_1',
      content: "Result of the user's request: Bracelet built with 3 parts.",
    }]);
    expect(JSON.stringify(sent[0])).not.toContain('client_event_id');
  });
  it('an empty request sends the "could not tell" commentary and starts no run', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    delegate(transport, 'item_9');
    rig.timers.advance(SETTLE_MS);
    expect(rig.runs).toHaveLength(0);
    expect(commentaries(transport)).toEqual([
      { type: 'session.commentary.append', delegation_id: 'item_9', content: emptyCommentary() },
    ]);
  });
  it('a repeated delegation id starts only one run', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS * 5);
    expect(rig.runs).toHaveLength(1);
  });
  it('two delegations before the request closes get one run and both get the commentary', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make a band and then explode it');
    delegate(transport, 'item_1');
    delegate(transport, 'item_2');
    rig.timers.advance(SETTLE_MS);
    expect(rig.runs).toHaveLength(1);
    rig.runs[0]!.finish({ status: 'done', reply: 'Done.' });
    await flush();
    expect(commentaries(transport).map(event => event.delegation_id)).toEqual(['item_1', 'item_2']);
  });
  it('a failed run sends the sanitized error as commentary', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    rig.runs[0]!.finish({ status: 'error', message: 'the agent stopped early' });
    await flush();
    expect(commentaries(transport)[0]!.content).toBe(
      'The request could not be completed. Tell the user: the agent stopped early',
    );
  });
  it('a run cancelled in the agent panel sends one short cancelled line', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    rig.runs[0]!.finish({ status: 'cancelled' });
    await flush();
    expect(commentaries(transport)[0]!.content).toBe(cancelledCommentary());
  });
  it('a request that arrives while the agent is busy is held, then runs when the agent is free', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make a wristband');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    speak(transport, 'now explode it');
    delegate(transport, 'item_2');
    rig.timers.advance(SETTLE_MS);
    expect(rig.runs).toHaveLength(1);
    expect(rig.session.getState().waiting).toBe(true);
    rig.runs[0]!.finish({ status: 'done', reply: 'Wristband done.' });
    await flush();
    expect(rig.runs).toHaveLength(2);
    expect(rig.runs[1]!.text).toBe('now explode it');
    expect(rig.session.getState().waiting).toBe(false);
    rig.runs[1]!.finish({ status: 'done', reply: 'Exploded.' });
    await flush();
    expect(commentaries(transport).map(event => [event.delegation_id, event.content])).toEqual([
      ['item_1', "Result of the user's request: Wristband done."],
      ['item_2', "Result of the user's request: Exploded."],
    ]);
  });
  it('a newer held request replaces the older one, and the older one gets the replaced commentary', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'first');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    speak(transport, 'second');
    delegate(transport, 'item_2');
    rig.timers.advance(SETTLE_MS);
    speak(transport, 'third');
    delegate(transport, 'item_3');
    rig.timers.advance(SETTLE_MS);
    expect(commentaries(transport)).toEqual([
      { type: 'session.commentary.append', delegation_id: 'item_2', content: replacedCommentary() },
    ]);
    rig.runs[0]!.finish({ status: 'done', reply: 'First done.' });
    await flush();
    expect(rig.runs.map(run => run.text)).toEqual(['first', 'third']);
  });
  it('a request waits while the typed agent is busy, and runs when onAgentIdle is called', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    rig.canRun.free = false;
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    expect(rig.runs).toHaveLength(0);
    expect(rig.session.getState().waiting).toBe(true);
    rig.canRun.free = true;
    rig.session.onAgentIdle();
    expect(rig.runs).toHaveLength(1);
    expect(rig.runs[0]!.text).toBe('make it');
  });
  it('a busy answer from the agent holds the request instead of failing it', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    rig.runs[0]!.finish({ status: 'busy' });
    await flush();
    expect(commentaries(transport)).toEqual([]);
    expect(rig.session.getState().waiting).toBe(true);
    rig.canRun.free = true;
    rig.session.onAgentIdle();
    expect(rig.runs).toHaveLength(2);
  });
  it('a raw JSON reply is not spoken as it is', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    rig.runs[0]!.finish({ status: 'done', reply: '{"parts":[]}' });
    await flush();
    expect(commentaries(transport)[0]!.content).not.toContain('{');
  });
  it('an agent that throws gives the failed-run commentary', async () => {
    const rig = setup({
      deps: {
        runAgent: async () => {
          throw new Error('crash');
        },
      },
    });
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    await flush();
    expect(commentaries(transport)[0]!.content).toContain('Tell the user: the workbench could not run the request');
  });
});
/* ---------- stop and release (requirement 50, one test per path) ---------- */
describe('stopping and the release of every resource (requirements 30, 31, 35, 36, 50)', () => {
  it('a user stop sends session.close, reads the used seconds from session.closed, and releases everything', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'hello');
    const stopping = rig.session.stop('user');
    expect(rig.session.getState().phase).toBe('stopping');
    expect(transport.sentTypes).toEqual(['session.close']);
    transport.emit(closedEvent(42));
    await stopping;
    expect(rig.session.getState()).toMatchObject({ phase: 'off', usedS: 42, message: null });
    expect(rig.session.getState().lines).toHaveLength(1);
    expectReleased(rig, transport);
  });
  it('a stop without session.closed gives up after closeWaitMs, and the used time stays unknown', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    const stopping = rig.session.stop('user');
    rig.timers.advance(CLOSE_WAIT_MS);
    await stopping;
    expect(rig.session.getState()).toMatchObject({ phase: 'off', usedS: null });
    expectReleased(rig, transport);
  });
  it('a second stop while stopping returns the same wait and sends session.close once', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    const first = rig.session.stop('user');
    const second = rig.session.stop('user');
    expect(second).toBe(first);
    expect(transport.sentTypes.filter(type => type === 'session.close')).toHaveLength(1);
    transport.emit(closedEvent(1));
    await first;
  });
  it('a stop during a voice run cancels the run, sends no commentary, and says so', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    speak(transport, 'and then this');
    delegate(transport, 'item_2');
    rig.timers.advance(SETTLE_MS);
    const stopping = rig.session.stop('user');
    expect(rig.runs[0]!.signal.aborted).toBe(true);
    rig.runs[0]!.finish({ status: 'cancelled' });
    transport.emit(closedEvent(5));
    await stopping;
    expect(commentaries(transport)).toEqual([]);
    expect(rig.session.getState().message).toEqual({ kind: 'info', code: 'run_cancelled' });
    expectReleased(rig, transport);
  });
  it('a stop during a start aborts the start and releases the transport, with no message', async () => {
    const timers = new FakeTimers();
    const transport = new FakeTransport();
    transport.startImpl = signal => new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const session = new VoiceSession({
      createTransport: () => transport,
      runAgent: async () => ({ status: 'cancelled' }),
      timers,
      checkConfigured: async () => true,
      lang: 'en',
    });
    const starting = session.start();
    await flush();
    expect(session.getState().phase).toBe('connecting');
    await session.stop('user');
    await starting;
    expect(transport.startSignal?.aborted).toBe(true);
    expect(session.getState()).toMatchObject({ phase: 'off', message: null });
    expect(transport.closeCalls).toBeGreaterThan(0);
    expect(timers.pending).toBe(0);
  });
  it('a stop while the server is being asked (checking) releases without a transport', async () => {
    const rig = setup({ checkImpl: () => new Promise<boolean>(() => undefined) });
    const starting = rig.session.start();
    await flush();
    expect(rig.session.getState().phase).toBe('checking');
    await rig.session.stop('user');
    expect(rig.session.getState().phase).toBe('off');
    expect(rig.timers.pending).toBe(0);
    void starting;
  });
  it('the idle auto-stop runs after 120 s with no transcript, and says it stopped because nothing was said', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    rig.timers.advance(IDLE_STOP_MS);
    await flush();
    expect(transport.sentTypes).toEqual(['session.close']);
    rig.timers.advance(CLOSE_WAIT_MS);
    await flush();
    expect(rig.session.getState().message).toEqual({ kind: 'info', code: 'stopped_idle' });
    expectReleased(rig, transport);
  });
  it('transcript restarts the idle wait, so a talking user is not stopped', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    rig.timers.advance(IDLE_STOP_MS - 1000);
    speak(transport, 'still here');
    rig.timers.advance(IDLE_STOP_MS - 1000);
    expect(rig.session.getState().phase).toBe('live');
    expect(transport.sentTypes).toEqual([]);
  });
  it('a running agent run holds off the idle stop, and the wait restarts when the run ends', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    rig.timers.advance(IDLE_STOP_MS + 5000);
    expect(rig.session.getState().phase).toBe('live');
    expect(transport.sentTypes).toEqual([]);
    rig.runs[0]!.finish({ status: 'done', reply: 'Done.' });
    await flush();
    rig.timers.advance(IDLE_STOP_MS - 1000);
    expect(rig.session.getState().phase).toBe('live');
    rig.timers.advance(1000);
    await flush();
    expect(transport.sentTypes).toEqual(['session.commentary.append', 'session.close']);
  });
  it('the session cap ends the session after 10 minutes, and the warning shows a minute before', async () => {
    // The idle stop is set past the cap, so only the cap can end this session.
    const rig = setup({ deps: { timing: { idleStopMs: SESSION_CAP_MS * 2 } } });
    const transport = await goLive(rig);
    rig.timers.advance(CAP_WARN_MS);
    expect(rig.session.getState().capWarning).toBe(true);
    expect(rig.session.getState().phase).toBe('live');
    rig.timers.advance(SESSION_CAP_MS - CAP_WARN_MS);
    await flush();
    expect(transport.sentTypes).toContain('session.close');
    rig.timers.advance(CLOSE_WAIT_MS);
    await flush();
    expect(rig.session.getState().message).toEqual({ kind: 'info', code: 'stopped_cap' });
    expectReleased(rig, transport);
  });
  it('leaving the page closes at once, without waiting for session.closed', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    await rig.session.stop('page');
    expect(transport.sentTypes).toEqual(['session.close']);
    expect(rig.session.getState()).toMatchObject({ phase: 'off', message: null });
    expectReleased(rig, transport);
  });
  it('a stop clears the held request and the detector, so nothing runs afterwards', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'half a request');
    delegate(transport, 'item_1');
    const stopping = rig.session.stop('user');
    transport.emit(closedEvent(0));
    await stopping;
    rig.timers.advance(SETTLE_MS * 10);
    expect(rig.runs).toHaveLength(0);
  });
  it('a stop that does not wait for the service (page) still drops the pending run', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    await rig.session.stop('page');
    expect(rig.runs[0]!.signal.aborted).toBe(true);
    expectReleased(rig, transport);
  });
});
/* ---------- lost connection and service events (requirements 33, 34) ---------- */
describe('lost connection and service events (requirements 33, 34)', () => {
  it('a closed channel ends the session at once with connection_lost, keeps the transcript, and shows no used time', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'hello there');
    transport.link('channel_closed');
    await flush();
    expect(rig.session.getState()).toMatchObject({
      phase: 'off', usedS: null, message: { kind: 'error', code: 'connection_lost' },
    });
    expect(rig.session.getState().lines).toHaveLength(1);
    expectReleased(rig, transport);
  });
  it('a peer that is down for less than 5 s is not a loss, and a recovery cancels the wait', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.link('peer_down');
    rig.timers.advance(LOST_GRACE_MS - 1000);
    transport.link('peer_up');
    rig.timers.advance(LOST_GRACE_MS * 2);
    expect(rig.session.getState().phase).toBe('live');
  });
  it('a peer that stays down for 5 s is a lost connection', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.link('peer_down');
    rig.timers.advance(LOST_GRACE_MS);
    await flush();
    expect(rig.session.getState()).toMatchObject({ phase: 'off', message: { kind: 'error', code: 'connection_lost' } });
    expectReleased(rig, transport);
  });
  it('a lost connection does not stop a run that is already going, and its result is not sent', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    speak(transport, 'make it');
    delegate(transport, 'item_1');
    rig.timers.advance(SETTLE_MS);
    transport.link('channel_closed');
    expect(rig.runs[0]!.signal.aborted).toBe(false);
    rig.runs[0]!.finish({ status: 'done', reply: 'Finished after the loss.' });
    await flush();
    expect(commentaries(transport)).toEqual([]);
    expectReleased(rig, transport);
  });
  it('the service closing the session on its own: connection_lost shows the lost message', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.emit(closedEvent(null, 'connection_lost'));
    await flush();
    expect(rig.session.getState()).toMatchObject({ phase: 'off', message: { kind: 'error', code: 'connection_lost' } });
    expectReleased(rig, transport);
  });
  it('the service closing the session at its duration limit: stopped_cap (info), with the used seconds', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.emit(closedEvent(600, 'expired'));
    await flush();
    expect(rig.session.getState()).toMatchObject({ phase: 'off', usedS: 600, message: { kind: 'info', code: 'stopped_cap' } });
    expectReleased(rig, transport);
  });
  it('the service ending for another reason shows service_error', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.emit(closedEvent(7, 'content'));
    await flush();
    expect(rig.session.getState()).toMatchObject({ phase: 'off', message: { kind: 'error', code: 'service_error' } });
    expectReleased(rig, transport);
  });
  it('a service error event shows a short message and keeps the session going', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.emit({ type: 'error', code: 'unknown_parameter' });
    expect(rig.session.getState()).toMatchObject({ phase: 'live', message: { kind: 'error', code: 'service_error' } });
  });
});
/* ---------- mute, language, speaking and batching ---------- */
describe('mute, language and the transcript', () => {
  it('mute switches the microphone off, tells the service, and shows the muted status; unmute reverses both', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    rig.session.mute(true);
    expect(transport.mic).toEqual([false]);
    expect(transport.sentTypes).toEqual(['session.input_audio.mute']);
    expect(visibleStatus(rig.session.getState())).toBe('muted');
    rig.session.mute(false);
    expect(transport.mic).toEqual([false, true]);
    expect(transport.sentTypes).toEqual(['session.input_audio.mute', 'session.input_audio.unmute']);
    expect(visibleStatus(rig.session.getState())).toBe('listening');
  });
  it('a language change while live sends one session-wide instruction, and not again for the same language', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    rig.session.notifyLanguage('zh-TW');
    rig.session.notifyLanguage('zh-TW');
    expect(transport.sent).toEqual([{
      type: 'session.instructions.append',
      delegation_id: null,
      content: languageNote('zh-TW'),
    }]);
  });
  it('a language change while off sends nothing', async () => {
    const rig = setup();
    rig.session.notifyLanguage('zh-TW');
    expect(rig.transports).toHaveLength(0);
  });
  it('output speech shows speaking until the line gap has passed', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    transport.emit({ type: 'session.output_transcript.delta', delta: 'All set.', startMs: null, endMs: null });
    expect(visibleStatus(rig.session.getState())).toBe('speaking');
    rig.timers.advance(DEFAULT_TIMING.lineGapMs);
    expect(visibleStatus(rig.session.getState())).toBe('listening');
  });
  it('transcript changes reach listeners at most once per 100 ms', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    let notified = 0;
    rig.session.subscribe(() => {
      notified += 1;
    });
    for (let index = 0; index < 5; index++) speak(transport, `word${index} `);
    expect(notified).toBe(0);
    rig.timers.advance(DEFAULT_TIMING.renderBatchMs);
    expect(notified).toBe(1);
    expect(rig.session.getState().lines[0]!.text).toBe('word0 word1 word2 word3 word4 ');
  });
  it('a listener can stop hearing about changes after unsubscribe', async () => {
    const rig = setup();
    const transport = await goLive(rig);
    let notified = 0;
    const unsubscribe = rig.session.subscribe(() => {
      notified += 1;
    });
    unsubscribe();
    transport.emit({ type: 'session.input_audio.muted' });
    rig.session.mute(true);
    expect(notified).toBe(0);
  });
});
/* ---------- the pure reducer and the visible status (requirement 22) ---------- */
describe('voice state reducer and visible status', () => {
  it('maps each phase and activity to the status the panel shows', () => {
    const base: VoiceState = { ...INITIAL_VOICE_STATE };
    expect(visibleStatus(base)).toBe('off');
    expect(visibleStatus({ ...base, phase: 'checking' })).toBe('asking');
    expect(visibleStatus({ ...base, phase: 'connecting' })).toBe('connecting');
    expect(visibleStatus({ ...base, phase: 'stopping' })).toBe('stopping');
    expect(visibleStatus({ ...base, phase: 'live' })).toBe('listening');
    expect(visibleStatus({ ...base, phase: 'live', speaking: true })).toBe('speaking');
    expect(visibleStatus({ ...base, phase: 'live', waiting: true })).toBe('waiting');
    expect(visibleStatus({ ...base, phase: 'live', working: true, waiting: true })).toBe('working');
    expect(visibleStatus({ ...base, phase: 'live', muted: true, working: true })).toBe('muted');
  });
  it('the reducer ignores repeated values and returns the same state object', () => {
    const state = voiceReducer(INITIAL_VOICE_STATE, { type: 'muted', muted: false });
    expect(state).toBe(INITIAL_VOICE_STATE);
    expect(voiceReducer(INITIAL_VOICE_STATE, { type: 'delta', delta: { side: 'user', text: '', startMs: null, endMs: null } }))
      .toBe(INITIAL_VOICE_STATE);
  });
  it('ended keeps the transcript and clears the activity', () => {
    const live: VoiceState = {
      ...INITIAL_VOICE_STATE,
      phase: 'live',
      working: true,
      waiting: true,
      muted: true,
      lines: [{ id: 1, side: 'user', text: 'x', startMs: null, endMs: null }],
      nextLineId: 2,
    };
    const ended = voiceReducer(live, { type: 'ended', usedS: 9, message: null });
    expect(ended).toMatchObject({ phase: 'off', working: false, waiting: false, muted: false, usedS: 9 });
    expect(ended.lines).toHaveLength(1);
  });
});
