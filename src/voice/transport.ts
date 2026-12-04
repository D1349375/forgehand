import type { LiveEvent, LiveOutbound } from '../../shared/voice-events';
/**
 * The browser side of a voice session, as the controller sees it (design section 4). The WebRTC
 * implementation is in webrtc-transport.ts; the controller tests use a fake. Nothing here touches a browser API.
 */
/** Why a session could not start. The controller turns each code into a message (VoiceMessageCode). */
export type StartFailureCode =
  | 'not_configured'
  | 'no_access'
  | 'limit'
  | 'daily_limit'
  | 'busy'
  | 'mic_denied'
  | 'mic_missing'
  | 'unsupported'
  | 'connect_timeout'
  | 'unavailable';
export class VoiceStartError extends Error {
  readonly code: StartFailureCode;
  constructor(code: StartFailureCode) {
    super(code);
    this.name = 'VoiceStartError';
    this.code = code;
  }
}
/**
 * What the connection reports about itself. `channel_closed` is immediate; `peer_down` and `peer_up` come from the
 * peer connection state. The controller decides how long a `peer_down` may last (requirement 33).
 */
export type LinkEvent = 'channel_closed' | 'peer_down' | 'peer_up';
export interface VoiceTransport {
  /** Opens the microphone, the peer connection and the data channel, and resolves after `session.started`. */
  start(signal: AbortSignal): Promise<void>;
  /** Sends one outbound event. Does nothing when the channel is not open. */
  send(event: LiveOutbound): void;
  /** Turns the microphone track on or off locally, so no audio is sent while off (requirement 24). */
  setMicEnabled(enabled: boolean): void;
  /** The name the browser gives the microphone (`MediaStreamTrack.label`), or null before one is open (voice decision 19). */
  micLabel?(): string | null;
  /** Stops the microphone tracks, closes the channel and the peer connection. Safe to call more than once. */
  close(): Promise<void>;
  onEvent(handler: (event: LiveEvent) => void): () => void;
  onLink(handler: (link: LinkEvent) => void): () => void;
}
/** How one agent run ended, as `runAgent` reports it to the controller. */
export type AgentRunOutcome =
  | { status: 'done'; reply: string }
  | { status: 'error'; message: string }
  | { status: 'cancelled' }
  | { status: 'busy' };
/** Runs one request through the existing agent path. The signal aborts a voice-started run (requirement 30). */
export type RunAgent = (text: string, signal: AbortSignal) => Promise<AgentRunOutcome>;
/** The clock and the timers. Tests pass a fake, so no test waits on a real timer. */
export interface Timers {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}
/** The browser clock. Only the real app uses it; tests inject their own. */
export const systemTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};
