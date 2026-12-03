import type { Page, Route } from '@playwright/test';
import { serializeSseEvent } from '../../shared/agent';
/**
 * A scripted stand-in for GPT-Live's WebRTC side (voice design section 11). `installFakeLive` adds an init script that
 * replaces `RTCPeerConnection` with a fake peer and wraps `getUserMedia` so the audio requests are counted. The test
 * drives the data channel through `window.__live`: it emits service events, closes the channel, and reads what the page
 * sent. The Chromium fake microphone still serves the audio request. No network call leaves the page.
 */
export interface FakeLiveApi {
  /** Outbound events the page sent on the data channel, parsed. */
  sent: Array<Record<string, unknown>>;
  /** How many peer connections the page created. */
  peers: number;
  /** How many audio `getUserMedia` calls the page made (the microphone). */
  audioCalls: number;
  /** The constraints of every `getUserMedia` call, as JSON text. */
  calls: string[];
  /** Makes the next microphone request fail with NotAllowedError. */
  denyMic: boolean;
  /** When true (the default), `session.close` is answered with `session.closed` after a tick. */
  autoClose: boolean;
  /** The microphone tracks the page opened. */
  tracks: MediaStreamTrack[];
  /** Delivers one service event to the page, as the data channel would. */
  emit(event: Record<string, unknown>): void;
  /** Closes the data channel, as a dropped connection does. */
  closeChannel(): void;
  /** Sets the peer connection state (`failed`, `disconnected`, `connected`). */
  setPeerState(state: string): void;
}
declare global {
  interface Window {
    __live: FakeLiveApi;
  }
}
/** The init script. It must not refer to anything outside its own body, because Playwright serializes it. */
function fakeLiveScript() {
  type Listener = (event: unknown) => void;
  const listeners = () => {
    const map = new Map<string, Listener[]>();
    return {
      add(type: string, fn: Listener) {
        map.set(type, [...(map.get(type) ?? []), fn]);
      },
      fire(type: string, event: unknown) {
        for (const fn of map.get(type) ?? []) fn(event);
      },
    };
  };
  const live: FakeLiveApi & { channel: FakeChannel | null; peer: FakePeer | null } = {
    sent: [],
    peers: 0,
    audioCalls: 0,
    calls: [],
    denyMic: false,
    autoClose: true,
    tracks: [],
    channel: null,
    peer: null,
    emit(event) {
      live.channel?.emit(event);
    },
    closeChannel() {
      live.channel?.close();
    },
    setPeerState(state) {
      live.peer?.setPeerState(state);
    },
  };
  class FakeChannel {
    readyState = 'open';
    private readonly l = listeners();
    addEventListener(type: string, fn: Listener) {
      this.l.add(type, fn);
    }
    send(data: string) {
      const parsed = JSON.parse(data) as Record<string, unknown>;
      live.sent.push(parsed);
      if (live.autoClose && parsed.type === 'session.close') {
        setTimeout(() => this.emit({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 3 } }), 0);
      }
    }
    emit(event: unknown) {
      this.l.fire('message', { data: JSON.stringify(event) });
    }
    close() {
      if (this.readyState === 'closed') return;
      this.readyState = 'closed';
      this.l.fire('close', {});
    }
  }
  class FakePeer {
    connectionState = 'new';
    iceGatheringState = 'new';
    localDescription: { type: string; sdp: string } | null = null;
    private readonly l = listeners();
    constructor() {
      live.peers += 1;
      live.peer = this;
    }
    addTrack() {
      return null;
    }
    createDataChannel(label: string) {
      const channel = new FakeChannel();
      live.channel = channel;
      return Object.assign(channel, { label });
    }
    async createOffer() {
      return { type: 'offer', sdp: 'v=0\r\no=fake-offer\r\n' };
    }
    async setLocalDescription(description: { type: string; sdp: string }) {
      this.localDescription = description;
      this.iceGatheringState = 'complete';
      this.l.fire('icegatheringstatechange', {});
    }
    async setRemoteDescription() {
      return undefined;
    }
    addEventListener(type: string, fn: Listener) {
      this.l.add(type, fn);
    }
    setPeerState(state: string) {
      this.connectionState = state;
      this.l.fire('connectionstatechange', {});
    }
    close() {
      this.connectionState = 'closed';
    }
  }
  window.RTCPeerConnection = FakePeer as unknown as typeof RTCPeerConnection;
  const media = navigator.mediaDevices;
  const original = media.getUserMedia.bind(media);
  media.getUserMedia = async (constraints: MediaStreamConstraints) => {
    live.calls.push(JSON.stringify(constraints));
    if (!constraints.audio) return original(constraints);
    live.audioCalls += 1;
    if (live.denyMic) throw new DOMException('Permission denied by the test', 'NotAllowedError');
    const stream = await original({ audio: constraints.audio, video: false });
    live.tracks.push(...stream.getAudioTracks());
    return stream;
  };
  window.__live = live;
}
/** Installs the fake peer for every page of this test. Call it before `page.goto`. */
export async function installFakeLive(page: Page): Promise<void> {
  await page.addInitScript(fakeLiveScript);
}
/** Routes the voice endpoints. Defaults: configured, a session that answers, and a scripted agent reply. */
export async function routeVoice(page: Page, options: {
  configured?: boolean;
  session?: (route: Route) => Promise<void>;
} = {}): Promise<void> {
  await page.route('**/api/voice/status', route => route.fulfill({
    json: { configured: options.configured ?? true, model: 'gpt-live-1.1' },
  }));
  await page.route('**/api/voice/session', route => {
    if (options.session) return options.session(route);
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sdp: 'v=0\r\no=fake-answer\r\n' }) });
  });
}
/** A session error body in the route's shape (voice requirement 9). */
export function voiceErrorRoute(route: Route, status: number, code: string, message: string): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code, message } }) });
}
/** An agent answer as a stream: a final reply and done. The workbench reads the same events as from the real agent. */
export function agentReplyBody(reply: string): string {
  return [serializeSseEvent('final', { reply }), serializeSseEvent('done', {})].join('');
}
