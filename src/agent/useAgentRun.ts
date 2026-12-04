import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { AgentTurn, ToolResult } from '../../shared/agent';
import type { ExportScope } from '../../shared/export-plan';
import type { Lang } from '../../shared/i18n/lang';
import { apiHeaders } from '../i18n/api';
import { AGENT_UI } from '../i18n/agent';
import type { AgentRunOutcome } from '../voice/transport';
import { applyStateEvent, type StateEffects } from './apply-state';
import { parseAgentEvent } from './events';
import { buildAgentRequest, errorMessageFromBody, type RunSnapshot } from './request';
import { agentRunReducer, initialAgentRunState } from './run-reducer';
import type { SseFrame } from './sse';
import { readAgentStream } from './stream';

/** How the hook reads from and writes to the workbench. Held in a ref, so these can change every render. */
export interface AgentRunOptions {
  /** The language of this run: sent as `Accept-Language` so the agent answers in it (english-ui R19). */
  lang: Lang;
  /** Applies one state event's workspace change: an undo step when `recordUndo`, else a plain replace. */
  applyWorkspace(effects: StateEffects): void;
  setTryingOn(on: boolean): void;
  /** Starts (`wrist`, with the object to wear) or stops (`off`) body fit the agent asked for (body-fit R64). */
  setBodyFit?(change: NonNullable<StateEffects['bodyFit']>): void;
  /** Called for every `result` event, so the page can keep a tool's detail (the latest `fit_to_body` card). */
  onToolResult?(result: ToolResult): void;
  /** Hides (true) or shows (false) the camera image the agent asked for. The caller decides whether it applies. */
  setCameraHidden?(hidden: boolean): void;
  /** Opens the export dialog with the scope the agent chose. The agent never downloads; the user does. */
  openExport?(scope: ExportScope): void;
  /** The workbench state to start a run from. */
  getSnapshot(): RunSnapshot;
  getTurns(): AgentTurn[];
  pushTurn(turn: AgentTurn): void;
}


/**
 * Runs one agent request at a time. All run logic is in `agentRunReducer`; this
 * hook only does I/O: POST `/api/agent`, read the event stream, and hand `state`
 * events to the workbench callbacks.
 */
export function useAgentRun(options: AgentRunOptions) {
  const [state, dispatch] = useReducer(agentRunReducer, initialAgentRunState);
  /** The instruction of the latest run, whoever started it (the agent panel's form or another control such as 請代理建議). */
  const [lastInstruction, setLastInstruction] = useState('');
  /** True after a language switch cleared the display, until the next run starts (english-ui R39). */
  const [cleared, setCleared] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const controllerRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  useEffect(() => () => controllerRef.current?.abort(), []);

  /**
   * Starts one run and resolves with how it ended. Callers that do not need the outcome ignore it. The voice hook uses it to
   * send a commentary back to GPT-Live (voice R15). `busy` means another run is active; nothing is started then.
   */
  const run = useCallback(async (instruction: string): Promise<AgentRunOutcome> => {
    const text = instruction.trim();
    if (runningRef.current) return { status: 'busy' };
    // Empty text never reaches the model. The panel's form and the voice controller both send text.
    if (!text) return { status: 'error', message: '' };
    runningRef.current = true;
    setLastInstruction(text);
    setCleared(false);
    // The texts of this run are in the language it started in; a switch is not possible while it runs (english-ui R7).
    const ui = AGENT_UI[optionsRef.current.lang];
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    const requestId = crypto.randomUUID();
    const snapshot = optionsRef.current.getSnapshot();
    // Manual editing is disabled during a run, so the workspace only changes through this
    // run's own events. Track it here so a second `state` event in the same chunk builds on
    // the first instead of on a React state that has not rendered yet.
    let workspace = snapshot.workspace;
    // The outcome of this run, read after it ends (see `outcomeOf`).
    let finalReply = '';
    let failure: string | null = null;
    const fail = (message: string) => {
      failure = message;
      dispatch({ type: 'fail', message });
    };
    const outcomeOf = (): AgentRunOutcome => {
      if (signal.aborted) return { status: 'cancelled' };
      if (failure !== null) return { status: 'error', message: failure };
      return { status: 'done', reply: finalReply };
    };
    dispatch({ type: 'start' });

    const handleFrame = (frame: SseFrame) => {
      const event = parseAgentEvent(frame);
      if (!event) return;
      if (event.type === 'state') {
        // An event the workspace rejects is dropped; the run goes on.
        const effects = applyStateEvent(event.payload, workspace);
        if (!effects) return;
        workspace = effects.after;
        optionsRef.current.applyWorkspace(effects);
        if (effects.tryOn !== undefined) optionsRef.current.setTryingOn(effects.tryOn);
        if (effects.bodyFit) optionsRef.current.setBodyFit?.(effects.bodyFit);
        if (effects.cameraHidden !== undefined) optionsRef.current.setCameraHidden?.(effects.cameraHidden);
        if (effects.exportDialog !== undefined) optionsRef.current.openExport?.(effects.exportDialog);
        return;
      }
      if (event.type === 'result') optionsRef.current.onToolResult?.(event.result);
      if (event.type === 'final') {
        finalReply = event.reply;
        optionsRef.current.pushTurn({ instruction: text, reply: event.reply });
      }
      if (event.type === 'error') failure = event.message;
      dispatch({ type: 'event', event });
    };

    try {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...apiHeaders(optionsRef.current.lang) },
        body: JSON.stringify(buildAgentRequest(text, snapshot, optionsRef.current.getTurns(), requestId)),
        signal,
      });
      if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('text/event-stream') || !response.body) {
        // 400 and 429 arrive as JSON before any stream starts.
        const body: unknown = await response.json().catch(() => null);
        if (signal.aborted) return outcomeOf();
        fail(errorMessageFromBody(body, response.status, optionsRef.current.lang));
        return outcomeOf();
      }

      const { sawDone } = await readAgentStream(response.body, signal, handleFrame);
      if (signal.aborted) return outcomeOf(); // cancelled while reading: the reducer already says so
      if (!sawDone) fail(ui.connectionLost);
    } catch (cause) {
      if (signal.aborted) return outcomeOf(); // cancel() already moved the reducer to 'cancelled'
      fail(cause instanceof TypeError ? ui.networkFailed : ui.runFailed);
    } finally {
      // After cancel() a newer run may own these; only the current run releases them.
      if (controllerRef.current === controller) { controllerRef.current = null; runningRef.current = false; }
    }
    return outcomeOf();
  }, []);

  const cancel = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controllerRef.current = null;
    runningRef.current = false; // a new run may start right away
    controller.abort();
    dispatch({ type: 'cancel' });
  }, []);

  /**
   * A language switch (english-ui R39): the log, the reply, the error and the shown instruction go, and the panel shows the
   * note. The conversation history (`getTurns`) is kept. Ignored while a run is going.
   */
  const clearDisplay = useCallback(() => {
    if (runningRef.current) return;
    dispatch({ type: 'clear' });
    setLastInstruction('');
    setCleared(true);
  }, []);
  return {
    run,
    cancel,
    clearDisplay,
    cleared,
    active: state.status === 'running',
    instruction: lastInstruction,
    status: state.status,
    log: state.log,
    reply: state.reply,
    error: state.error,
  };
}

export type AgentRun = ReturnType<typeof useAgentRun>;
