import { apiHeaders } from '../i18n/api';
import type { Lang } from '../../shared/i18n/lang';
import {
  CONNECT_TIMEOUT_MS, ICE_GATHER_TIMEOUT_MS, VoiceErrorBodySchema, VoiceSessionResponseSchema,
} from '../../shared/voice';
import { parseLiveEvent, type LiveEvent, type LiveOutbound } from '../../shared/voice-events';
import {
  VoiceStartError, type LinkEvent, type StartFailureCode, type Timers, type VoiceTransport,
} from './transport';
/*
 * The WebRTC transport (design section 5, steps 3 to 9; requirements 1, 2, 11, 21, 28, 46, 50). Every browser
 * object comes in through WebRtcDeps, so Node tests use fakes. It never sends session.start or
 * session.input_audio.append (requirement 11).
 */
/** The microphone tracks. A browser MediaStreamTrack fits this shape. */
export interface TrackLike {
  enabled: boolean;
  /** The device name; a browser MediaStreamTrack has it. Optional so a fake track needs no name. */
  readonly label?: string;
  stop(): void;
}
export interface StreamLike {
  getTracks(): TrackLike[];
}
/** A data channel. A browser RTCDataChannel fits this shape. */
export interface ChannelLike {
  readonly readyState: string;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}
/** A peer connection. A browser RTCPeerConnection fits this shape (checked by createBrowserPeer below). */
export interface PeerLike {
  readonly connectionState: string;
  readonly iceGatheringState: string;
  readonly localDescription: { sdp?: string } | null;
  addTrack(track: TrackLike, stream: StreamLike): unknown;
  createDataChannel(label: string): ChannelLike;
  createOffer(): Promise<{ sdp?: string }>;
  setLocalDescription(description: { type: 'offer'; sdp: string }): Promise<void>;
  setRemoteDescription(description: { type: 'answer'; sdp: string }): Promise<void>;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  close(): void;
}
/** The reply of POST /api/voice/session as far as the transport reads it. */
export interface HttpResponseLike {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}
export interface WebRtcDeps {
  /** The page language, sent as Accept-Language on the session request (requirement 17). */
  lang: Lang;
  timers: Timers;
  /** Missing in a browser without microphone access: the start then fails with `unsupported`. */
  getUserMedia?(constraints: MediaStreamConstraints): Promise<StreamLike>;
  /** Missing in a browser without WebRTC: the start then fails with `unsupported`. */
  createPeer?(): PeerLike;
  fetch(url: string, init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  }): Promise<HttpResponseLike>;
  /** Plays the model's voice (the remote track) and stops it on release. */
  audio: {
    play(stream: StreamLike): void;
    stop(): void;
  };
}
/** The data channel label GPT-Live expects (requirement 1, design section 5 step 5). */
export const DATA_CHANNEL_LABEL = 'oai-events';
const SESSION_URL = '/api/voice/session';
/** Maps the server's error codes to the start failure codes of the controller (design section 9). */
const SERVER_CODES: Readonly<Record<string, StartFailureCode>> = {
  VOICE_NOT_CONFIGURED: 'not_configured',
  VOICE_NO_ACCESS: 'no_access',
  VOICE_LIMIT: 'limit',
  DAILY_LIMIT: 'daily_limit',
  VOICE_BUSY: 'busy',
};
/** A microphone error by its name. Denial and missing hardware have their own messages (requirement 32). */
function micFailure(error: unknown): StartFailureCode {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'mic_denied' : 'mic_missing';
}
function abortError(): Error {
  const error = new Error('voice start aborted');
  error.name = 'AbortError';
  return error;
}
/** The code of a failed session request: the server's own code when it sent one, otherwise unavailable. */
function failureFromBody(body: unknown): StartFailureCode {
  const parsed = VoiceErrorBodySchema.safeParse(body);
  if (!parsed.success) return 'unavailable';
  return SERVER_CODES[parsed.data.error.code] ?? 'unavailable';
}
/** A real RTCPeerConnection, typed against PeerLike so a change to the browser API fails the type check. */
export const createBrowserPeer = (): PeerLike => new RTCPeerConnection();
interface Waiter {
  resolve(): void;
  reject(error: unknown): void;
}
class WebRtcTransport implements VoiceTransport {
  private stream: StreamLike | null = null;
  private micName: string | null = null;
  private peer: PeerLike | null = null;
  private channel: ChannelLike | null = null;
  private closed = false;
  private startedSeen = false;
  private startWaiter: Waiter | null = null;
  private readonly timers = new Map<string, unknown>();
  private readonly eventHandlers = new Set<(event: LiveEvent) => void>();
  private readonly linkHandlers = new Set<(link: LinkEvent) => void>();
  constructor(private readonly deps: WebRtcDeps) {}
  async start(signal: AbortSignal): Promise<void> {
    if (this.closed) throw abortError();
    if (!this.deps.getUserMedia || !this.deps.createPeer) throw new VoiceStartError('unsupported');
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', () => {
      void this.close();
    }, { once: true });
    try {
      await this.connect(signal);
    } catch (error) {
      this.release();
      if (error instanceof VoiceStartError || this.closed) throw error;
      throw new VoiceStartError('unavailable');
    }
  }
  /** Design section 5 steps 3 to 9. Each await is followed by a check, so a close during an await releases the rest. */
  private async connect(signal: AbortSignal): Promise<void> {
    const getUserMedia = this.deps.getUserMedia;
    const createPeer = this.deps.createPeer;
    if (!getUserMedia || !createPeer) throw new VoiceStartError('unsupported');
    let stream: StreamLike;
    try {
      stream = await getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      throw new VoiceStartError(micFailure(error));
    }
    this.stream = stream;
    this.micName = stream.getTracks()[0]?.label ?? null;
    this.throwIfClosed(signal);
    const peer = createPeer();
    this.peer = peer;
    for (const track of stream.getTracks()) peer.addTrack(track, stream);
    peer.addEventListener('track', event => {
      const streams = (event as { streams?: readonly StreamLike[] }).streams;
      const first = streams?.[0];
      if (first) this.deps.audio.play(first);
    });
    peer.addEventListener('connectionstatechange', () => this.onPeerState(peer.connectionState));
    const channel = peer.createDataChannel(DATA_CHANNEL_LABEL);
    this.channel = channel;
    channel.addEventListener('message', event => this.onMessage(event));
    channel.addEventListener('close', () => this.onChannelClosed());
    const offer = await peer.createOffer();
    this.throwIfClosed(signal);
    if (!offer.sdp) throw new VoiceStartError('unavailable');
    await peer.setLocalDescription({ type: 'offer', sdp: offer.sdp });
    this.throwIfClosed(signal);
    await this.waitForIce(peer);
    this.throwIfClosed(signal);
    const sdp = peer.localDescription?.sdp ?? offer.sdp;
    const response = await this.deps.fetch(SESSION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...apiHeaders(this.deps.lang) },
      body: JSON.stringify({ sdp }),
      signal,
    });
    this.throwIfClosed(signal);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new VoiceStartError(failureFromBody(body));
    const answer = VoiceSessionResponseSchema.safeParse(body);
    if (!answer.success) throw new VoiceStartError('unavailable');
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.data.sdp });
    this.throwIfClosed(signal);
    await this.waitForStarted();
  }
  /** Waits for ICE gathering to finish, at most ICE_GATHER_TIMEOUT_MS. Then the offer goes out with what was gathered. */
  private waitForIce(peer: PeerLike): Promise<void> {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = (): void => {
        this.clearTimer('ice');
        this.startWaiter = null;
        resolve();
      };
      this.startWaiter = { resolve: done, reject };
      peer.addEventListener('icegatheringstatechange', () => {
        if (peer.iceGatheringState === 'complete') done();
      });
      this.setTimer('ice', ICE_GATHER_TIMEOUT_MS, done);
    });
  }
  /** Waits for session.started on the channel, at most CONNECT_TIMEOUT_MS (requirement 32). */
  private waitForStarted(): Promise<void> {
    if (this.startedSeen) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      this.startWaiter = { resolve, reject };
      this.setTimer('connect', CONNECT_TIMEOUT_MS, () => {
        this.startWaiter = null;
        reject(new VoiceStartError('connect_timeout'));
      });
    });
  }
  private onMessage(event: unknown): void {
    if (this.closed) return;
    const parsed = parseLiveEvent((event as { data?: unknown }).data);
    if (!parsed) return;
    if (parsed.type === 'session.started') {
      this.startedSeen = true;
      this.clearTimer('connect');
      const waiter = this.startWaiter;
      this.startWaiter = null;
      waiter?.resolve();
    }
    for (const handler of this.eventHandlers) handler(parsed);
  }
  private onPeerState(state: string): void {
    if (this.closed) return;
    if (state === 'failed' || state === 'disconnected') this.emitLink('peer_down');
    if (state === 'connected') this.emitLink('peer_up');
  }
  private onChannelClosed(): void {
    if (this.closed) return;
    this.startWaiter?.reject(new VoiceStartError('unavailable'));
    this.startWaiter = null;
    this.emitLink('channel_closed');
  }
  private emitLink(link: LinkEvent): void {
    for (const handler of this.linkHandlers) handler(link);
  }
  private throwIfClosed(signal: AbortSignal): void {
    if (this.closed || signal.aborted) throw abortError();
  }
  /** Sends nothing before session.started (design section 5), and nothing once closed. */
  send(event: LiveOutbound): void {
    const channel = this.channel;
    if (this.closed || !this.startedSeen || !channel || channel.readyState !== 'open') return;
    channel.send(JSON.stringify(event));
  }
  setMicEnabled(enabled: boolean): void {
    if (!this.stream) return;
    for (const track of this.stream.getTracks()) track.enabled = enabled;
  }
  micLabel(): string | null {
    return this.stream ? this.micName : null;
  }
  async close(): Promise<void> {
    this.closed = true;
    this.eventHandlers.clear();
    this.linkHandlers.clear();
    this.release();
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
  /** Stops the tracks, closes the channel and the peer, and clears the timers. Runs on every path, and may run more than once. */
  private release(): void {
    for (const handle of this.timers.values()) this.clearTimerHandle(handle);
    this.timers.clear();
    const waiter = this.startWaiter;
    this.startWaiter = null;
    waiter?.reject(abortError());
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.channel?.close();
    this.channel = null;
    this.peer?.close();
    this.peer = null;
    this.deps.audio.stop();
  }
  private setTimer(name: string, ms: number, callback: () => void): void {
    this.clearTimer(name);
    this.timers.set(name, this.deps.timers.setTimeout(() => {
      this.timers.delete(name);
      callback();
    }, ms));
  }
  private clearTimer(name: string): void {
    const handle = this.timers.get(name);
    if (handle === undefined) return;
    this.clearTimerHandle(handle);
    this.timers.delete(name);
  }
  private clearTimerHandle(handle: unknown): void {
    this.deps.timers.clearTimeout(handle);
  }
}
/** A WebRTC transport for one session. Create one per session; a transport cannot be reused after close. */
export function createWebRtcTransport(deps: WebRtcDeps): VoiceTransport {
  return new WebRtcTransport(deps);
}
