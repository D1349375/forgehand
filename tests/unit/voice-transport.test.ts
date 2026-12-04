import { describe, expect, it } from 'vitest';
import { CONNECT_TIMEOUT_MS, ICE_GATHER_TIMEOUT_MS } from '../../shared/voice';
import {
  commentaryAppend, inputAudioMute, instructionsAppend, parseLiveEvent, sessionClose,
} from '../../shared/voice-events';
import {
  createWebRtcTransport, type ChannelLike, type HttpResponseLike, type PeerLike, type StreamLike,
  type TrackLike, type WebRtcDeps,
} from '../../src/voice/webrtc-transport';
import { VoiceStartError, type Timers, type VoiceTransport } from '../../src/voice/transport';
import { loadNoticeAccepted, saveNoticeAccepted, VOICE_NOTICE_KEY } from '../../src/voice/notice-store';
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
class Emitter {
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}
class FakeTrack implements TrackLike {
  enabled = true;
  stopped = false;
  stop(): void {
    this.stopped = true;
  }
}
class FakeStream implements StreamLike {
  constructor(readonly tracks: FakeTrack[]) {}
  getTracks(): TrackLike[] {
    return this.tracks;
  }
}
class FakeChannel extends Emitter implements ChannelLike {
  readonly readyState: string = 'open';
  readonly sent: string[] = [];
  closed = false;
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
}
class FakePeer extends Emitter implements PeerLike {
  connectionState = 'new';
  iceGatheringState = 'gathering';
  localDescription: { sdp?: string } | null = null;
  closed = false;
  constructor(readonly log: string[], readonly channel: FakeChannel) {
    super();
  }
  addTrack(): unknown {
    this.log.push('addTrack');
    return {};
  }
  createDataChannel(label: string): ChannelLike {
    this.log.push(`createDataChannel:${label}`);
    return this.channel;
  }
  async createOffer(): Promise<{ sdp?: string }> {
    this.log.push('createOffer');
    return { sdp: 'v=0 offer' };
  }
  async setLocalDescription(description: { type: 'offer'; sdp: string }): Promise<void> {
    this.log.push('setLocalDescription');
    this.localDescription = { sdp: `${description.sdp} candidates` };
  }
  async setRemoteDescription(description: { type: 'answer'; sdp: string }): Promise<void> {
    this.log.push(`setRemoteDescription:${description.sdp}`);
  }
  close(): void {
    this.closed = true;
    this.log.push('close');
  }
  /** ICE gathering finishes: the state changes and the listeners are told. */
  completeIce(): void {
    this.iceGatheringState = 'complete';
    this.emit('icegatheringstatechange');
  }
}
interface Harness {
  deps: WebRtcDeps;
  timers: FakeTimers;
  log: string[];
  stream: FakeStream;
  peer: FakePeer;
  channel: FakeChannel;
  fetched: Array<{ url: string; init: { headers: Record<string, string>; body: string } }>;
  audio: { played: StreamLike[]; stopped: number };
}
type Overrides = Partial<WebRtcDeps>;
function makeHarness(overrides: Overrides = {}): Harness {
  const timers = new FakeTimers();
  const log: string[] = [];
  const stream = new FakeStream([new FakeTrack(), new FakeTrack()]);
  const channel = new FakeChannel();
  const peer = new FakePeer(log, channel);
  const fetched: Harness['fetched'] = [];
  const audio = { played: [] as StreamLike[], stopped: 0 };
  const response: HttpResponseLike = { ok: true, status: 201, json: async () => ({ sdp: 'v=0 answer' }) };
  const deps: WebRtcDeps = {
    lang: 'en',
    timers,
    getUserMedia: async () => stream,
    createPeer: () => peer,
    fetch: async (url, init) => {
      fetched.push({ url, init });
      return response;
    },
    audio: {
      play: given => audio.played.push(given),
      stop: () => {
        audio.stopped += 1;
      },
    },
    ...overrides,
  };
  return { deps, timers, log, stream, peer, channel, fetched, audio };
}
/** Lets the promise chain of start() run up to its next wait. */
async function flush(): Promise<void> {
  for (let index = 0; index < 30; index++) await Promise.resolve();
}
/**
 * Starts a transport and gets it to the wait for session.started: the offer is made, ICE completes, the answer is
 * applied. Returns the start promise in an object so the async helper does not wait for session.started itself.
 */
async function startToStartWait(harness: Harness, transport: VoiceTransport, signal: AbortSignal) {
  const started = transport.start(signal);
  await flush();
  harness.peer.completeIce();
  await flush();
  return { started };
}
const sessionStarted = (channel: FakeChannel): void => {
  channel.emit('message', { data: JSON.stringify({ type: 'session.started' }) });
};
const everyTrackStopped = (harness: Harness): boolean => harness.stream.tracks.every(track => track.stopped);
/* ---------- tests ---------- */
describe('WebRTC transport: the order of the browser calls (design section 5)', () => {
  it('asks for the microphone with the three audio options, then adds the track and creates the channel before the offer', async () => {
    const harness = makeHarness();
    let constraints: MediaStreamConstraints | undefined;
    harness.deps.getUserMedia = async given => {
      constraints = given;
      return harness.stream;
    };
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    expect(constraints).toEqual({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    expect(harness.log.slice(0, 5)).toEqual([
      'addTrack', 'addTrack', 'createDataChannel:oai-events', 'createOffer', 'setLocalDescription',
    ]);
    expect(harness.log).toContain('setRemoteDescription:v=0 answer');
  });
  it('sends the offer with the candidates gathered, to the session route, with Accept-Language', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    expect(harness.fetched).toHaveLength(1);
    expect(harness.fetched[0]!.url).toBe('/api/voice/session');
    expect(harness.fetched[0]!.init.headers).toMatchObject({ 'Content-Type': 'application/json', 'Accept-Language': 'en' });
    expect(JSON.parse(harness.fetched[0]!.init.body)).toEqual({ sdp: 'v=0 offer candidates' });
  });
  it('does not wait for ICE longer than 4 s, then sends the offer with what was gathered', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const started = transport.start(new AbortController().signal);
    await flush();
    harness.timers.advance(ICE_GATHER_TIMEOUT_MS);
    await flush();
    expect(harness.fetched).toHaveLength(1);
    expect(JSON.parse(harness.fetched[0]!.init.body).sdp).toBe('v=0 offer candidates');
    sessionStarted(harness.channel);
    await started;
  });
  it('waits for session.started, and gives up with connect_timeout after 15 s', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    harness.timers.advance(CONNECT_TIMEOUT_MS);
    await expect(started).rejects.toMatchObject({ code: 'connect_timeout' });
    expect(everyTrackStopped(harness)).toBe(true);
    expect(harness.peer.closed).toBe(true);
    expect(harness.channel.closed).toBe(true);
    expect(harness.audio.stopped).toBeGreaterThan(0);
    expect(harness.timers.pending).toBe(0);
  });
});
describe('WebRTC transport: what it sends and receives', () => {
  it('sends nothing before session.started, and never session.start or session.input_audio.append', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    transport.send(sessionClose());
    expect(harness.channel.sent).toEqual([]);
    sessionStarted(harness.channel);
    await started;
    transport.send(commentaryAppend('item_1', 'Done.'));
    transport.send(inputAudioMute());
    transport.send(sessionClose());
    const types = harness.channel.sent.map(raw => JSON.parse(raw).type);
    expect(types).toEqual(['session.commentary.append', 'session.input_audio.mute', 'session.close']);
    const all = harness.channel.sent.join('\n');
    expect(all).not.toContain('"session.start"');
    expect(all).not.toContain('input_audio.append');
    expect(all).not.toContain('client_event_id');
  });
  it('the outbound instruction has no client_event_id and a null delegation_id', () => {
    expect(JSON.parse(JSON.stringify(instructionsAppend('Speak English.')))).toEqual({
      type: 'session.instructions.append',
      delegation_id: null,
      content: 'Speak English.',
    });
  });
  it('delivers parsed events to the handlers, and stops after unsubscribe', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const seen: string[] = [];
    const unsubscribe = transport.onEvent(event => seen.push(event.type));
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    harness.channel.emit('message', { data: 'not json' });
    harness.channel.emit('message', { data: JSON.stringify({ type: 'unknown.event' }) });
    unsubscribe();
    harness.channel.emit('message', { data: JSON.stringify({ type: 'session.paused' }) });
    expect(seen).toEqual(['session.started']);
  });
  it('plays the model voice from the remote track, and stops it on release', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    const remote = new FakeStream([]);
    harness.peer.emit('track', { streams: [remote] });
    sessionStarted(harness.channel);
    await started;
    expect(harness.audio.played).toEqual([remote]);
    await transport.close();
    expect(harness.audio.stopped).toBeGreaterThan(0);
  });
  it('mutes and unmutes the local microphone tracks', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    transport.setMicEnabled(false);
    expect(harness.stream.tracks.map(track => track.enabled)).toEqual([false, false]);
    transport.setMicEnabled(true);
    expect(harness.stream.tracks.map(track => track.enabled)).toEqual([true, true]);
  });
  it('reports failed or disconnected as peer_down, recovery as peer_up, and a closed channel as channel_closed', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const links: string[] = [];
    transport.onLink(link => links.push(link));
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    for (const state of ['disconnected', 'connected', 'failed']) {
      harness.peer.connectionState = state;
      harness.peer.emit('connectionstatechange');
    }
    harness.channel.emit('close');
    expect(links).toEqual(['peer_down', 'peer_up', 'peer_down', 'channel_closed']);
  });
  it('a channel that closes before session.started fails the start with unavailable, and releases everything', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    harness.channel.emit('close');
    await expect(started).rejects.toMatchObject({ code: 'unavailable' });
    expect(everyTrackStopped(harness)).toBe(true);
  });
});
describe('WebRTC transport: the failure codes (design section 9)', () => {
  const answerWith = (body: unknown, status: number): WebRtcDeps['fetch'] =>
    async () => ({ ok: status < 300, status, json: async () => body });
  const cases: Array<[string, unknown, number, string]> = [
    ['no key', { error: { code: 'VOICE_NOT_CONFIGURED', message: 'x' } }, 503, 'not_configured'],
    ['no access', { error: { code: 'VOICE_NO_ACCESS', message: 'x' } }, 403, 'no_access'],
    ['limit', { error: { code: 'VOICE_LIMIT', message: 'x' } }, 429, 'limit'],
    ['daily limit', { error: { code: 'DAILY_LIMIT', message: 'x' } }, 429, 'daily_limit'],
    ['busy', { error: { code: 'VOICE_BUSY', message: 'x' } }, 429, 'busy'],
    ['upstream failure', { error: { code: 'VOICE_UNAVAILABLE', message: 'x' } }, 502, 'unavailable'],
    ['unreadable body', 'not an object', 500, 'unavailable'],
  ];
  for (const [label, body, status, code] of cases) {
    it(`maps ${label} to ${code}, and releases the microphone and the connection`, async () => {
      const harness = makeHarness({ fetch: answerWith(body, status) });
      const transport = createWebRtcTransport(harness.deps);
      const { started } = await startToStartWait(harness, transport, new AbortController().signal);
      await expect(started).rejects.toMatchObject({ code });
      expect(everyTrackStopped(harness)).toBe(true);
      expect(harness.peer.closed).toBe(true);
      expect(harness.channel.closed).toBe(true);
      expect(harness.audio.stopped).toBeGreaterThan(0);
    });
  }
  it('a network error on the session request is unavailable, with the microphone released', async () => {
    const harness = makeHarness({
      fetch: async () => {
        throw new TypeError('network down');
      },
    });
    const transport = createWebRtcTransport(harness.deps);
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    await expect(started).rejects.toBeInstanceOf(VoiceStartError);
    await expect(started).rejects.toMatchObject({ code: 'unavailable' });
    expect(everyTrackStopped(harness)).toBe(true);
  });
  it('a denied microphone is mic_denied, and no connection is made', async () => {
    const harness = makeHarness({
      getUserMedia: async () => {
        throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
      },
    });
    const transport = createWebRtcTransport(harness.deps);
    await expect(transport.start(new AbortController().signal)).rejects.toMatchObject({ code: 'mic_denied' });
    expect(harness.log).toEqual([]);
    expect(harness.fetched).toEqual([]);
  });
  it('a missing microphone is mic_missing', async () => {
    const harness = makeHarness({
      getUserMedia: async () => {
        throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      },
    });
    const transport = createWebRtcTransport(harness.deps);
    await expect(transport.start(new AbortController().signal)).rejects.toMatchObject({ code: 'mic_missing' });
  });
  it('a browser without microphone access or WebRTC is unsupported', async () => {
    const noMic = createWebRtcTransport(makeHarness({ getUserMedia: undefined }).deps);
    await expect(noMic.start(new AbortController().signal)).rejects.toMatchObject({ code: 'unsupported' });
    const noPeer = createWebRtcTransport(makeHarness({ createPeer: undefined }).deps);
    await expect(noPeer.start(new AbortController().signal)).rejects.toMatchObject({ code: 'unsupported' });
  });
  it('an abort during the start releases the microphone, the channel and the peer, and clears the timers', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const controller = new AbortController();
    const { started } = await startToStartWait(harness, transport, controller.signal);
    controller.abort();
    await expect(started).rejects.toThrow();
    expect(everyTrackStopped(harness)).toBe(true);
    expect(harness.peer.closed).toBe(true);
    expect(harness.channel.closed).toBe(true);
    expect(harness.timers.pending).toBe(0);
  });
  it('a microphone that arrives after the close is stopped at once', async () => {
    let resolveMic: (stream: StreamLike) => void = () => undefined;
    const harness = makeHarness({
      getUserMedia: () => new Promise<StreamLike>(resolve => {
        resolveMic = resolve;
      }),
    });
    const transport = createWebRtcTransport(harness.deps);
    const started = transport.start(new AbortController().signal);
    await flush();
    await transport.close();
    resolveMic(harness.stream);
    await expect(started).rejects.toThrow();
    expect(everyTrackStopped(harness)).toBe(true);
  });
});
describe('WebRTC transport: release on every path (requirement 50)', () => {
  it('a normal close stops the tracks, closes the channel and the peer, clears the timers, and is safe to call twice', async () => {
    const harness = makeHarness();
    const transport = createWebRtcTransport(harness.deps);
    const seen: string[] = [];
    transport.onEvent(event => seen.push(event.type));
    const { started } = await startToStartWait(harness, transport, new AbortController().signal);
    sessionStarted(harness.channel);
    await started;
    await transport.close();
    await transport.close();
    expect(everyTrackStopped(harness)).toBe(true);
    expect(harness.channel.closed).toBe(true);
    expect(harness.peer.closed).toBe(true);
    expect(harness.timers.pending).toBe(0);
    harness.channel.emit('message', { data: JSON.stringify({ type: 'session.paused' }) });
    expect(seen).toEqual(['session.started']);
  });
});
describe('parseLiveEvent (shared/voice-events)', () => {
  it('reads a transcript delta with its times', () => {
    expect(parseLiveEvent(JSON.stringify({
      type: 'session.input_transcript.delta', delta: 'What is', start_ms: 1000, end_ms: 1200,
    }))).toEqual({ type: 'session.input_transcript.delta', delta: 'What is', startMs: 1000, endMs: 1200 });
  });
  it('reads a delegation with its id and offset', () => {
    expect(parseLiveEvent({
      type: 'session.delegation.created',
      offset_ms: 11800,
      delegation: { id: 'item_1', type: 'delegation', target: 'client' },
    })).toEqual({ type: 'session.delegation.created', delegationId: 'item_1', offsetMs: 11800 });
  });
  it('reads session.closed with its reason and usage, and keeps the event when the usage is malformed', () => {
    expect(parseLiveEvent({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 42 } }))
      .toEqual({ type: 'session.closed', reason: 'close_requested', usageSeconds: 42 });
    expect(parseLiveEvent({ type: 'session.closed', usage: 'bad' }))
      .toEqual({ type: 'session.closed', reason: null, usageSeconds: null });
  });
  it('reads an error with its code and never keeps the message', () => {
    expect(parseLiveEvent({
      type: 'error',
      error: { type: 'invalid_request_error', code: 'unknown_parameter', message: 'secret text', client_event_id: 'x' },
    })).toEqual({ type: 'error', code: 'unknown_parameter' });
    expect(parseLiveEvent({ type: 'error' })).toEqual({ type: 'error', code: null });
  });
  it('returns null for malformed JSON, a missing type, an unknown type, or a required field that is missing', () => {
    expect(parseLiveEvent('{not json')).toBeNull();
    expect(parseLiveEvent(null)).toBeNull();
    expect(parseLiveEvent({ delta: 'x' })).toBeNull();
    expect(parseLiveEvent({ type: 'session.something.new' })).toBeNull();
    expect(parseLiveEvent({ type: 'session.input_transcript.delta', start_ms: 1 })).toBeNull();
    expect(parseLiveEvent({ type: 'session.delegation.created', delegation: {} })).toBeNull();
  });
  it('reads the acknowledgements by type', () => {
    expect(parseLiveEvent({ type: 'session.commentary.appended', start_ms: 1, end_ms: 2 }))
      .toEqual({ type: 'session.commentary.appended' });
  });
  it('a usage update gives the seconds, and session.started needs nothing else', () => {
    expect(parseLiveEvent({ type: 'session.usage.updated', usage: { seconds: 15 } }))
      .toEqual({ type: 'session.usage.updated', usageSeconds: 15 });
    expect(parseLiveEvent({ type: 'session.started', session: {} })).toEqual({ type: 'session.started' });
  });
});
describe('notice store (requirement 20)', () => {
  it('stores the acceptance and reads it back', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(loadNoticeAccepted(storage)).toBe(false);
    saveNoticeAccepted(storage);
    expect(values.get(VOICE_NOTICE_KEY)).toBe('accepted');
    expect(loadNoticeAccepted(storage)).toBe(true);
  });
  it('works with a blocked storage: nothing throws and the notice shows again', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('blocked');
      },
    };
    expect(loadNoticeAccepted(blocked)).toBe(false);
    expect(() => saveNoticeAccepted(blocked)).not.toThrow();
    expect(loadNoticeAccepted(null)).toBe(false);
  });
});
