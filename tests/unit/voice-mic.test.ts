import { describe, expect, it } from 'vitest';
import type { LiveEvent, LiveOutbound } from '../../shared/voice-events';
import { DEFAULT_TIMING, VoiceSession } from '../../src/voice/session';
import { INITIAL_VOICE_STATE, voiceReducer } from '../../src/voice/state';
import type { LinkEvent, Timers, VoiceTransport } from '../../src/voice/transport';
import { voiceTimingOverride } from '../../src/voice/timing-override';
/**
 * The microphone label and the silence hint (voice decision 19). A fake transport and a fake clock; no browser, no network.
 */
class Clock implements Timers {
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
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.jobs].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      const first = due[0];
      if (!first) break;
      this.jobs.delete(first[0]);
      this.time = first[1].at;
      first[1].callback();
    }
    this.time = end;
  }
}
class MicTransport implements VoiceTransport {
  readonly sent: LiveOutbound[] = [];
  private readonly eventHandlers = new Set<(event: LiveEvent) => void>();
  constructor(private readonly label: string | null) {}
  async start(): Promise<void> {}
  send(event: LiveOutbound): void {
    this.sent.push(event);
  }
  setMicEnabled(): void {}
  micLabel(): string | null {
    return this.label;
  }
  async close(): Promise<void> {
    this.eventHandlers.clear();
  }
  onEvent(handler: (event: LiveEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => {
      this.eventHandlers.delete(handler);
    };
  }
  onLink(_handler: (link: LinkEvent) => void): () => void {
    return () => undefined;
  }
  emit(event: LiveEvent): void {
    for (const handler of [...this.eventHandlers]) handler(event);
  }
}
function setup(label: string | null = 'Test microphone') {
  const clock = new Clock();
  const transports: MicTransport[] = [];
  const session = new VoiceSession({
    createTransport: () => {
      const transport = new MicTransport(label);
      transports.push(transport);
      return transport;
    },
    runAgent: async () => ({ status: 'done', reply: '' }),
    timers: clock,
    checkConfigured: async () => true,
    lang: 'en',
  });
  return { clock, transports, session };
}
const inputDelta = (delta: string): LiveEvent => ({ type: 'session.input_transcript.delta', delta, startMs: 0, endMs: 100 });
describe('microphone label (voice decision 19)', () => {
  it('shows the device name while live, and clears it when the session ends', async () => {
    const { session, transports } = setup('USB Headset');
    await session.start();
    expect(session.getState().micLabel).toBe('USB Headset');
    // 'page' does not wait for session.closed, so the fake clock need not advance.
    await session.stop('page');
    expect(transports.length).toBe(1);
    expect(session.getState().micLabel).toBeNull();
  });

  it('is null when the transport cannot name the device', async () => {
    const { session } = setup(null);
    await session.start();
    expect(session.getState().micLabel).toBeNull();
  });
});
describe('silence hint (voice decision 19)', () => {
  it('shows after 20 s of session with no input transcript', async () => {
    const { session, clock } = setup();
    await session.start();
    clock.advance(DEFAULT_TIMING.micHintMs - 1);
    expect(session.getState().micHint).toBe(false);
    clock.advance(1);
    expect(session.getState().micHint).toBe(true);
  });

  it('does not show when an input transcript arrived first', async () => {
    const { session, clock, transports } = setup();
    await session.start();
    transports[0]!.emit(inputDelta('hello'));
    clock.advance(DEFAULT_TIMING.micHintMs * 2);
    expect(session.getState().micHint).toBe(false);
  });

  it('clears once an input transcript arrives after the hint showed', async () => {
    const { session, clock, transports } = setup();
    await session.start();
    clock.advance(DEFAULT_TIMING.micHintMs);
    expect(session.getState().micHint).toBe(true);
    transports[0]!.emit(inputDelta('hi'));
    expect(session.getState().micHint).toBe(false);
  });

  it('is cleared when the session ends, and a new session starts without it', async () => {
    const { session, clock } = setup();
    await session.start();
    clock.advance(DEFAULT_TIMING.micHintMs);
    await session.stop('page');
    expect(session.getState().micHint).toBe(false);
    await session.start();
    expect(session.getState().micHint).toBe(false);
  });

  it('never shows while the session is off', () => {
    const { session, clock } = setup();
    clock.advance(DEFAULT_TIMING.micHintMs * 3);
    expect(session.getState().micHint).toBe(false);
  });
});
describe('reducer, mic fields', () => {
  it('start and ended both reset the label and the hint', () => {
    const shown = { ...INITIAL_VOICE_STATE, micLabel: 'Mic', micHint: true };
    expect(voiceReducer(shown, { type: 'start' })).toMatchObject({ micLabel: null, micHint: false });
    expect(voiceReducer(shown, { type: 'ended', usedS: null, message: null })).toMatchObject({ micLabel: null, micHint: false });
  });

  it('returns the same object when nothing changes', () => {
    expect(voiceReducer(INITIAL_VOICE_STATE, { type: 'mic-hint', hint: false })).toBe(INITIAL_VOICE_STATE);
    expect(voiceReducer(INITIAL_VOICE_STATE, { type: 'mic-label', label: null })).toBe(INITIAL_VOICE_STATE);
  });
});
describe('timing override (design section 13, risk 6)', () => {
  it('reads known keys with non-negative numbers, and ignores the rest', () => {
    const search = `?voice-timings=${encodeURIComponent(JSON.stringify({ idleStopMs: 1500, micHintMs: -1, nope: 3, capWarnMs: 'x' }))}`;
    expect(voiceTimingOverride(search, 'development')).toEqual({ idleStopMs: 1500 });
  });

  it('is ignored in production mode, whatever the query says', () => {
    const search = `?voice-timings=${encodeURIComponent(JSON.stringify({ idleStopMs: 1500 }))}`;
    expect(voiceTimingOverride(search, 'production')).toEqual({});
  });

  it('ignores a malformed or non-object value', () => {
    expect(voiceTimingOverride('?voice-timings=%7B', 'development')).toEqual({});
    expect(voiceTimingOverride('?voice-timings=[1,2]', 'development')).toEqual({});
    expect(voiceTimingOverride('', 'development')).toEqual({});
  });

});
