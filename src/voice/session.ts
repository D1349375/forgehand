import type { Lang } from '../../shared/i18n/lang';
import {
  CAP_WARN_MS, CLOSE_WAIT_MS, IDLE_STOP_MS, LINE_GAP_MS, LOST_GRACE_MS, RENDER_BATCH_MS,
  REQUEST_MAX_CHARS, SESSION_CAP_MS, SETTLE_MAX_MS, SETTLE_MS,
} from '../../shared/voice';
import {
  commentaryAppend, inputAudioMute, inputAudioUnmute, instructionsAppend, sessionClose,
  type LiveEvent, type LiveOutbound,
} from '../../shared/voice-events';
import {
  cancelledCommentary, emptyCommentary, errorCommentary, languageNote, replacedCommentary, resultCommentary,
} from './commentary';
import { RequestDetector, type DetectedRequest } from './request-detector';
import { INITIAL_VOICE_STATE, voiceReducer, type VoiceAction, type VoiceMessage, type VoiceState } from './state';
import {
  VoiceStartError, type AgentRunOutcome, type LinkEvent, type RunAgent, type Timers, type VoiceTransport,
} from './transport';
/**
 * The session controller (design sections 5, 6; requirements 10 to 16, 18, 30 to 36, 50). It runs one voice session
 * from start to stop. It has no React and no browser API: the transport, the agent and the timers are injected.
 * It emits codes, not sentences. Every timer is kept by name, so a release clears them all.
 */
/** Timings and limits. The defaults come from shared/voice.ts; tests shorten or stretch them. */
export interface VoiceTiming {
  closeWaitMs: number;
  settleMs: number;
  settleMaxMs: number;
  lineGapMs: number;
  idleStopMs: number;
  sessionCapMs: number;
  capWarnMs: number;
  lostGraceMs: number;
  renderBatchMs: number;
  elapsedTickMs: number;
  maxChars: number;
  /** After this long with no input transcript, the microphone hint shows (voice decision 19). */
  micHintMs: number;
}
export const DEFAULT_TIMING: VoiceTiming = {
  closeWaitMs: CLOSE_WAIT_MS,
  settleMs: SETTLE_MS,
  settleMaxMs: SETTLE_MAX_MS,
  lineGapMs: LINE_GAP_MS,
  idleStopMs: IDLE_STOP_MS,
  sessionCapMs: SESSION_CAP_MS,
  capWarnMs: CAP_WARN_MS,
  lostGraceMs: LOST_GRACE_MS,
  renderBatchMs: RENDER_BATCH_MS,
  elapsedTickMs: 1000,
  maxChars: REQUEST_MAX_CHARS,
  micHintMs: 20_000,
};
/** Why a session ends. `user` and `page` are silent; `idle` and `cap` tell the user (requirements 35, 36). */
export type StopReason = 'user' | 'idle' | 'cap' | 'page';
export interface VoiceSessionDeps {
  /** A new transport for each session: a peer connection cannot be reused after it closes. */
  createTransport(): VoiceTransport;
  runAgent: RunAgent;
  timers: Timers;
  /** GET /api/voice/status: true when the server has a key (requirement 21, step 2 of design section 5). */
  checkConfigured(): Promise<boolean>;
  /** False while the typed agent or a generate or edit is busy (requirement 16). Defaults to always free. */
  canRun?(): boolean;
  /** The UI language when the page loaded; a change while live is sent with notifyLanguage. */
  lang: Lang;
  timing?: Partial<VoiceTiming>;
}
/** The timer names the controller uses. Each name holds at most one timer. */
type TimerName = 'idle' | 'cap' | 'capWarn' | 'elapsed' | 'speaking' | 'lost' | 'closeWait' | 'flush' | 'micHint';
type ClosedEvent = { usageSeconds: number | null };
/** Resolves a stop that waits for `session.closed`. `null` means the wait timed out or the link dropped. */
type CloseWaiter = (event: ClosedEvent | null) => void;
export class VoiceSession {
  private state: VoiceState = INITIAL_VOICE_STATE;
  private readonly listeners = new Set<(state: VoiceState) => void>();
  private readonly timing: VoiceTiming;
  private readonly handles = new Map<TimerName, unknown>();
  private readonly detector: RequestDetector;
  private transport: VoiceTransport | null = null;
  private unsubscribers: Array<() => void> = [];
  /** Changes when a session ends, so work started by an older session never writes to the new one. */
  private epoch = 0;
  private startAbort: AbortController | null = null;
  private pending: DetectedRequest | null = null;
  private runActive = false;
  private runAbort: AbortController | null = null;
  private closeWaiter: CloseWaiter | null = null;
  private stopping: Promise<void> | null = null;
  private lang: Lang;
  private startedAt = 0;
  /** An input transcript delta arrived in this session (cancels the microphone hint). */
  private heardInput = false;
  constructor(private readonly deps: VoiceSessionDeps) {
    this.timing = { ...DEFAULT_TIMING, ...deps.timing };
    this.lang = deps.lang;
    this.detector = new RequestDetector({
      timers: deps.timers,
      settleMs: this.timing.settleMs,
      settleMaxMs: this.timing.settleMaxMs,
      maxChars: this.timing.maxChars,
      onRequest: request => this.onRequest(request),
    });
  }
  getState(): VoiceState {
    return this.state;
  }
  subscribe(listener: (state: VoiceState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /** Starts a session. Does nothing unless the session is off. The notice must be accepted before the call. */
  async start(): Promise<void> {
    if (this.state.phase !== 'off') return;
    const epoch = this.epoch;
    const abort = new AbortController();
    this.startAbort = abort;
    this.dispatch({ type: 'start' });
    let configured: boolean;
    try {
      configured = await this.deps.checkConfigured();
    } catch {
      await this.failStart(epoch, 'unavailable');
      return;
    }
    if (epoch !== this.epoch) return;
    if (!configured) {
      await this.failStart(epoch, 'not_configured');
      return;
    }
    const transport = this.deps.createTransport();
    this.transport = transport;
    this.unsubscribers = [
      transport.onEvent(event => this.onEvent(event)),
      transport.onLink(link => this.onLink(link)),
    ];
    this.dispatch({ type: 'phase', phase: 'connecting' });
    try {
      await transport.start(abort.signal);
    } catch (error) {
      if (epoch !== this.epoch) return;
      await this.failStart(epoch, error instanceof VoiceStartError ? error.code : 'unavailable');
      return;
    }
    if (epoch !== this.epoch) return;
    this.goLive();
  }
  /**
   * Ends the session. Stop, auto-stop, cap, and page leaving all come here (design section 5). A live session sends
   * `session.close` and waits up to closeWaitMs for `session.closed`; `page` does not wait. A second call while
   * stopping returns the same promise. Resolves once the microphone and the connection are released.
   */
  stop(reason: StopReason = 'user'): Promise<void> {
    if (this.stopping) return this.stopping;
    const phase = this.state.phase;
    if (phase === 'off') return Promise.resolve();
    if (phase === 'checking' || phase === 'connecting') {
      this.startAbort?.abort();
      return this.endSession(null, null);
    }
    this.stopping = this.stopLive(reason).finally(() => {
      this.stopping = null;
    });
    return this.stopping;
  }
  /** Mutes or unmutes the microphone while live. The track is disabled and the service told (requirement 24). */
  mute(muted: boolean): void {
    if (this.state.phase !== 'live') return;
    this.transport?.setMicEnabled(!muted);
    this.send(muted ? inputAudioMute() : inputAudioUnmute());
    this.dispatch({ type: 'muted', muted });
  }
  /** The UI language changed. While live, one session-wide instruction names it (requirement 18). */
  notifyLanguage(lang: Lang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    if (this.state.phase === 'live') this.send(instructionsAppend(languageNote(lang)));
  }
  /** The typed agent or a generate or edit went idle: a held request may run now (requirement 16). */
  onAgentIdle(): void {
    if (this.state.phase === 'live') this.drainPending();
  }
  private goLive(): void {
    this.startedAt = this.deps.timers.now();
    this.dispatch({ type: 'phase', phase: 'live' });
    this.touchActivity();
    this.heardInput = false;
    this.dispatch({ type: 'mic-label', label: this.transport?.micLabel?.() ?? null });
    this.arm('micHint', this.timing.micHintMs, () => {
      if (!this.heardInput) this.dispatch({ type: 'mic-hint', hint: true });
    });
    this.arm('cap', this.timing.sessionCapMs, () => {
      void this.stop('cap');
    });
    if (this.timing.capWarnMs < this.timing.sessionCapMs) {
      this.arm('capWarn', this.timing.capWarnMs, () => this.dispatch({ type: 'cap-warning' }));
    }
    this.tickElapsed();
  }
  private tickElapsed(): void {
    const elapsedS = Math.floor((this.deps.timers.now() - this.startedAt) / 1000);
    this.dispatch({ type: 'elapsed', elapsedS });
    this.arm('elapsed', this.timing.elapsedTickMs, () => this.tickElapsed());
  }
  /** A start that failed before the session went live (requirement 32). Releases everything, then shows the code. */
  private async failStart(epoch: number, code: VoiceMessage['code']): Promise<void> {
    if (epoch !== this.epoch) return;
    await this.endSession(null, { kind: 'error', code });
  }
  private async stopLive(reason: StopReason): Promise<void> {
    const runCancelled = this.runActive;
    this.dispatch({ type: 'phase', phase: 'stopping' });
    this.pending = null;
    this.dispatch({ type: 'waiting', waiting: false });
    this.detector.reset();
    this.clearTimers();
    // A run started by voice is cancelled, and its result is never spoken (requirements 15, 30).
    if (runCancelled) this.runAbort?.abort();
    let usedS: number | null = null;
    if (this.transport) {
      if (reason === 'page') {
        this.send(sessionClose());
      } else {
        const closed = new Promise<ClosedEvent | null>(resolve => {
          this.closeWaiter = event => resolve(event);
          this.arm('closeWait', this.timing.closeWaitMs, () => this.resolveCloseWait(null));
        });
        this.send(sessionClose());
        const event = await closed;
        usedS = event?.usageSeconds ?? null;
      }
    }
    await this.endSession(usedS, this.messageFor(reason, runCancelled));
  }
  private messageFor(reason: StopReason, runCancelled: boolean): VoiceMessage | null {
    if (reason === 'idle') return { kind: 'info', code: 'stopped_idle' };
    if (reason === 'cap') return { kind: 'info', code: 'stopped_cap' };
    return runCancelled ? { kind: 'info', code: 'run_cancelled' } : null;
  }
  /**
   * Releases the session: unsubscribes, clears every timer, drops the pending request, closes the transport and sets
   * the state to off. The usage and message are shown afterwards. An ongoing agent run is not touched here.
   */
  private async endSession(usedS: number | null, message: VoiceMessage | null): Promise<void> {
    if (this.state.phase === 'off') return;
    const transport = this.transport;
    this.transport = null;
    this.startAbort = null;
    this.epoch++;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.pending = null;
    this.clearTimers();
    this.detector.reset();
    this.closeWaiter = null;
    this.dispatch({ type: 'ended', usedS, message });
    if (transport) await transport.close();
  }
  private onEvent(event: LiveEvent): void {
    const live = this.state.phase === 'live';
    switch (event.type) {
      case 'session.input_transcript.delta':
        this.heardInput = true;
        this.dispatch({ type: 'mic-hint', hint: false });
        this.dispatch({
          type: 'delta',
          delta: { side: 'user', text: event.delta, startMs: event.startMs, endMs: event.endMs },
        }, true);
        if (live) {
          this.detector.addText(event.delta);
          this.touchActivity();
        }
        return;
      case 'session.output_transcript.delta':
        this.dispatch({
          type: 'delta',
          delta: { side: 'assistant', text: event.delta, startMs: event.startMs, endMs: event.endMs },
        }, true);
        this.dispatch({ type: 'speaking', speaking: true });
        this.arm('speaking', this.timing.lineGapMs, () => this.dispatch({ type: 'speaking', speaking: false }));
        this.touchActivity();
        return;
      case 'session.delegation.created':
        if (live) this.detector.delegation(event.delegationId);
        return;
      case 'session.closed':
        this.onClosed(event.reason, event.usageSeconds);
        return;
      case 'error':
        // A rejected command. The session goes on; the event's own text is never shown (requirement 34).
        if (this.state.phase === 'live' || this.state.phase === 'stopping') {
          this.dispatch({ type: 'message', message: { kind: 'error', code: 'service_error' } });
        }
        return;
      default:
        return;
    }
  }
  private onClosed(reason: string | null, usageSeconds: number | null): void {
    if (this.closeWaiter) {
      this.resolveCloseWait({ usageSeconds });
      return;
    }
    // The service ended the session by itself (requirement 33 for a lost connection; other reasons are shown as errors).
    if (this.state.phase !== 'live') return;
    if (reason === 'connection_lost') {
      void this.endSession(null, { kind: 'error', code: 'connection_lost' });
    } else if (reason === 'expired') {
      void this.endSession(usageSeconds, { kind: 'info', code: 'stopped_cap' });
    } else {
      void this.endSession(usageSeconds, { kind: 'error', code: 'service_error' });
    }
  }
  private onLink(link: LinkEvent): void {
    const phase = this.state.phase;
    if (phase !== 'live' && phase !== 'stopping') return;
    if (link === 'peer_up') {
      this.disarm('lost');
    } else if (link === 'peer_down') {
      if (phase === 'live') this.arm('lost', this.timing.lostGraceMs, () => this.lost());
    } else {
      this.lost();
    }
  }
  /** The connection is gone. The transcript stays, the used time is not shown, and a running agent run goes on (requirement 33). */
  private lost(): void {
    const phase = this.state.phase;
    if (phase !== 'live' && phase !== 'stopping') return;
    this.resolveCloseWait(null);
    void this.endSession(null, phase === 'live' ? { kind: 'error', code: 'connection_lost' } : null);
  }
  private resolveCloseWait(event: ClosedEvent | null): void {
    const waiter = this.closeWaiter;
    this.closeWaiter = null;
    this.disarm('closeWait');
    waiter?.(event);
  }
  private onRequest(request: DetectedRequest): void {
    if (this.state.phase !== 'live') return;
    if (request.text === '') {
      this.answerAll(request.delegationIds, emptyCommentary());
      return;
    }
    this.drainPending();
    if (this.canRunNow()) void this.runRequest(request);
    else this.hold(request);
  }
  /** Runs one request through the agent and sends its result back as commentary (requirements 13 to 15). */
  private async runRequest(request: DetectedRequest): Promise<void> {
    const epoch = this.epoch;
    const abort = new AbortController();
    this.runActive = true;
    this.runAbort = abort;
    this.dispatch({ type: 'working', working: true });
    this.touchActivity();
    let outcome: AgentRunOutcome;
    try {
      outcome = await this.deps.runAgent(request.text, abort.signal);
    } catch {
      outcome = { status: 'error', message: 'the workbench could not run the request' };
    }
    this.runActive = false;
    this.runAbort = null;
    this.dispatch({ type: 'working', working: false });
    if (outcome.status === 'busy') {
      if (epoch === this.epoch && this.state.phase === 'live') this.hold(request);
      return;
    }
    if (epoch === this.epoch && this.state.phase === 'live') {
      this.answerAll(request.delegationIds, commentaryFor(outcome));
    }
    if (epoch === this.epoch) {
      this.touchActivity();
      this.drainPending();
    }
  }
  /** A request that arrives while the agent is busy. The newer one replaces an older held one (requirement 16). */
  private hold(request: DetectedRequest): void {
    if (this.pending) this.answerAll(this.pending.delegationIds, replacedCommentary());
    this.pending = request;
    this.dispatch({ type: 'waiting', waiting: true });
    this.touchActivity();
  }
  private drainPending(): void {
    if (!this.pending || this.state.phase !== 'live' || !this.canRunNow()) return;
    const request = this.pending;
    this.pending = null;
    this.dispatch({ type: 'waiting', waiting: false });
    void this.runRequest(request);
  }
  private canRunNow(): boolean {
    return !this.runActive && (this.deps.canRun?.() ?? true);
  }
  private answerAll(delegationIds: readonly string[], content: string): void {
    for (const delegationId of delegationIds) this.send(commentaryAppend(delegationId, content));
  }
  /** Silence auto-stop: 120 s with no transcript and no agent work (requirement 35). Agent work restarts the wait when it ends. */
  private touchActivity(): void {
    if (this.state.phase !== 'live') return;
    this.arm('idle', this.timing.idleStopMs, () => this.onIdle());
  }
  private onIdle(): void {
    if (this.runActive || this.pending || this.deps.canRun?.() === false) return;
    void this.stop('idle');
  }
  private send(event: LiveOutbound): void {
    try {
      this.transport?.send(event);
    } catch {
      // The channel is closing. The link event that follows releases the session.
    }
  }
  /** Applies an action. Transcript changes are batched: listeners hear about them at most once per renderBatchMs. */
  private dispatch(action: VoiceAction, batch = false): void {
    const next = voiceReducer(this.state, action);
    if (next === this.state) return;
    this.state = next;
    if (batch) {
      if (!this.handles.has('flush')) this.arm('flush', this.timing.renderBatchMs, () => this.notify());
      return;
    }
    this.notify();
  }
  private notify(): void {
    for (const listener of this.listeners) listener(this.state);
  }
  private arm(name: TimerName, ms: number, callback: () => void): void {
    this.disarm(name);
    const handle = this.deps.timers.setTimeout(() => {
      this.handles.delete(name);
      callback();
    }, ms);
    this.handles.set(name, handle);
  }
  private disarm(name: TimerName): void {
    const handle = this.handles.get(name);
    if (handle === undefined) return;
    this.deps.timers.clearTimeout(handle);
    this.handles.delete(name);
  }
  private clearTimers(): void {
    for (const handle of this.handles.values()) this.deps.timers.clearTimeout(handle);
    this.handles.clear();
    this.detector.reset();
  }
}
/** The commentary for one finished outcome. A busy outcome is held, not answered, so it has no text. */
function commentaryFor(outcome: AgentRunOutcome): string {
  switch (outcome.status) {
    case 'done':
      return resultCommentary(outcome.reply);
    case 'error':
      return errorCommentary(outcome.message);
    case 'cancelled':
      return cancelledCommentary();
    case 'busy':
      return '';
  }
}
