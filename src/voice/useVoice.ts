import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Lang } from '../../shared/i18n/lang';
import { VoiceStatusSchema } from '../../shared/voice';
import { apiHeaders } from '../i18n/api';
import type { AgentRun } from '../agent/useAgentRun';
import { loadNoticeAccepted, saveNoticeAccepted } from './notice-store';
import { VoiceSession } from './session';
import { visibleStatus, type VisibleStatus, type VoiceState } from './state';
import { systemTimers, type AgentRunOutcome, type RunAgent } from './transport';
import { createBrowserPeer, createWebRtcTransport, type StreamLike, type WebRtcDeps } from './webrtc-transport';
import { voiceTimingOverride } from './timing-override';
/**
 * The React side of voice (design sections 5, 7, 8; requirements 19 to 21, 31, 39). One instance per page: it builds
 * the session controller once, connects it to the agent hook, and exposes what the panel needs. It starts nothing
 * by itself; only `press` and `acceptNotice` start a session (requirement 39).
 */
export interface VoiceUi {
  state: VoiceState;
  status: VisibleStatus;
  /** True while the notice (requirement 20) is shown in place of the start. */
  noticeOpen: boolean;
  /** True while a session is connecting or live. The panel uses it for the dock's focus rule. */
  voiceLive: boolean;
  /** The voice button: starts when off (or shows the notice first), stops otherwise. */
  press(): void;
  acceptNotice(): void;
  cancelNotice(): void;
  toggleMute(): void;
}
/** The browser's local storage, or null when the browser blocks it (requirement 20: the notice then shows again). */
function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
/**
 * The element that plays GPT-Live's voice (the remote track). It is created on the first play, never in the DOM, and
 * stopped whenever the transport releases.
 */
function remoteAudioSink(): WebRtcDeps['audio'] {
  let element: HTMLAudioElement | null = null;
  return {
    play(stream: StreamLike) {
      element ??= new Audio();
      element.srcObject = stream as unknown as MediaStream;
      void element.play().catch(() => undefined);
    },
    stop() {
      if (!element) return;
      element.pause();
      element.srcObject = null;
    },
  };
}
export function useVoice(options: { lang: Lang; agent: AgentRun; busy: boolean }): VoiceUi {
  const { lang, agent, busy } = options;
  // The latest values, read by the controller's callbacks. The controller is built once, so it never sees a stale render.
  const langRef = useRef(lang);
  langRef.current = lang;
  const agentRef = useRef(agent);
  agentRef.current = agent;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [controller] = useState(() => new VoiceSession({
    // A new peer connection per start (the controller's factory); the language is read at each start.
    createTransport: () => createWebRtcTransport({
      lang: langRef.current,
      timers: systemTimers,
      getUserMedia: navigator.mediaDevices
        ? constraints => navigator.mediaDevices.getUserMedia(constraints)
        : undefined,
      createPeer: typeof RTCPeerConnection === 'function' ? createBrowserPeer : undefined,
      fetch: (url, init) => fetch(url, init),
      audio: remoteAudioSink(),
    }),
    runAgent: runAgentFrom(agentRef),
    timers: systemTimers,
    checkConfigured: checkConfigured(langRef),
    canRun: () => !agentRef.current.active && !busyRef.current,
    lang: langRef.current,
    timing: voiceTimingOverride(window.location.search, import.meta.env.MODE),
  }));
  const [noticeOpen, setNoticeOpen] = useState(false);
  const subscribe = useCallback((listener: () => void) => controller.subscribe(() => listener()), [controller]);
  const getState = useCallback(() => controller.getState(), [controller]);
  const state = useSyncExternalStore(subscribe, getState);
  const canRun = !agent.active && !busy;
  // A held request may run once the typed agent and the generate or edit work are free (voice requirement 16).
  useEffect(() => {
    if (canRun) controller.onAgentIdle();
  }, [canRun, controller]);
  // A language switch while live sends one instruction (requirement 18). Starts use the new language on their own.
  useEffect(() => {
    controller.notifyLanguage(lang);
  }, [lang, controller]);
  // Leaving the page for good, or unmounting, closes the session and releases the microphone (requirement 31).
  useEffect(() => {
    const onPageHide = () => {
      void controller.stop('page');
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      void controller.stop('page');
    };
  }, [controller]);
  const press = useCallback(() => {
    if (controller.getState().phase !== 'off') {
      void controller.stop('user');
      return;
    }
    if (loadNoticeAccepted(localStorageOrNull())) {
      void controller.start();
    } else {
      setNoticeOpen(true);
    }
  }, [controller]);
  const acceptNotice = useCallback(() => {
    saveNoticeAccepted(localStorageOrNull());
    setNoticeOpen(false);
    void controller.start();
  }, [controller]);
  const cancelNotice = useCallback(() => setNoticeOpen(false), []);
  const toggleMute = useCallback(() => {
    controller.mute(!controller.getState().muted);
  }, [controller]);
  return {
    state,
    status: visibleStatus(state),
    noticeOpen,
    voiceLive: state.phase === 'connecting' || state.phase === 'live',
    press,
    acceptNotice,
    cancelNotice,
    toggleMute,
  };
}
/**
 * Runs one voice request through the agent hook. An abort (voice stopped) cancels the run through the hook's own cancel
 * path (requirement 30). Resolves with the run's outcome, which the controller turns into a commentary.
 */
function runAgentFrom(agentRef: { current: AgentRun }): RunAgent {
  return (text, signal) => {
    if (signal.aborted) return Promise.resolve<AgentRunOutcome>({ status: 'cancelled' });
    const onAbort = () => agentRef.current.cancel();
    signal.addEventListener('abort', onAbort, { once: true });
    return agentRef.current.run(text).finally(() => signal.removeEventListener('abort', onAbort));
  };
}
/** GET /api/voice/status: true when the server has a key. Any failure rejects, and the controller shows "unavailable". */
function checkConfigured(langRef: { current: Lang }): () => Promise<boolean> {
  return async () => {
    const response = await fetch('/api/voice/status', { headers: apiHeaders(langRef.current) });
    if (!response.ok) throw new Error(`voice status ${response.status}`);
    const parsed = VoiceStatusSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('voice status shape');
    return parsed.data.configured;
  };
}
