import type { AgentEvent } from './events';
import { ToolErrorDetailSchema, type ToolResult } from '../../shared/agent';
/**
 * One line of the progress log. The reducer stores data only (english-ui design 6.3): the panel turns a tool entry into
 * 進行中 / In progress and a result entry into its line with `resultText(entry, lang)` at render time, in the current language.
 */
export interface LogEntry {
  id: number;
  kind: 'status' | 'tool' | 'result';
  /** The server's tool label. Null for a status line, and for a result with no tool before it (the panel shows `unknownToolLabel`). */
  label: string | null;
  /** The note of a status line, as the server wrote it. Null for tool and result entries. */
  text: string | null;
  /** Only for `result`. */
  ok: boolean | null;
  /** Only for `result`: the server's summary, which `resultText` uses unless the error code has a plain line of its own. */
  summary?: string;
  /** Only for `result`, and only for a failed tool: the error code from its detail. */
  code?: string;
}

export type AgentRunStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled';

export interface AgentRunState {
  status: AgentRunStatus;
  log: LogEntry[];
  reply: string | null;
  error: string | null;
}

export type AgentRunAction =
  | { type: 'start' }
  | { type: 'event'; event: AgentEvent }
  /** The run failed outside the event stream: HTTP error, lost connection, stream ended without `done`. */
  | { type: 'fail'; message: string }
  | { type: 'cancel' }
  /** A language switch: the log, the reply and the error go; a run in progress is never cleared. */
  | { type: 'clear' };

export const initialAgentRunState: AgentRunState = { status: 'idle', log: [], reply: null, error: null };

const append = (state: AgentRunState, entry: Omit<LogEntry, 'id'>): AgentRunState =>
  ({ ...state, log: [...state.log, { ...entry, id: state.log.length }] });

/**
 * All run logic as a pure function. Anything that arrives after the run has
 * ended (done, error, cancelled) is ignored, so a late frame cannot change what
 * the user already sees. `state` events change no UI state here: the hook
 * applies them to the workbench through `applyStateEvent`.
 */
export function agentRunReducer(state: AgentRunState, action: AgentRunAction): AgentRunState {
  if (action.type === 'start') return { status: 'running', log: [], reply: null, error: null };
  if (action.type === 'clear') return state.status === 'running' ? state : initialAgentRunState;
  if (state.status !== 'running') return state;
  switch (action.type) {
    case 'cancel':
      return { ...state, status: 'cancelled' };
    case 'fail':
      return { ...state, status: 'error', error: action.message };
    case 'event':
      return reduceEvent(state, action.event);
  }
}

const labelOfLatestTool = (state: AgentRunState): string | null =>
  [...state.log].reverse().find(entry => entry.kind === 'tool')?.label ?? null;

/** The error code of a failed tool result, if its detail carries one. */
function errorCodeOf(result: ToolResult): string | undefined {
  if (result.ok) return undefined;
  const detail = ToolErrorDetailSchema.safeParse(result.detail);
  return detail.success ? detail.data.code : undefined;
}

function reduceEvent(state: AgentRunState, event: AgentEvent): AgentRunState {
  switch (event.type) {
    case 'status':
      return event.note === null ? state : append(state, { kind: 'status', label: null, text: event.note, ok: null });
    case 'tool':
      return append(state, { kind: 'tool', label: event.label, text: null, ok: null });
    case 'result':
      // The loop emits a tool's `result` right after its `tool` event, so the latest tool entry is its own.
      return append(state, {
        kind: 'result', label: labelOfLatestTool(state), text: null, ok: event.result.ok,
        summary: event.result.summary, code: errorCodeOf(event.result),
      });
    case 'state':
      return state;
    case 'final':
      return { ...state, reply: event.reply };
    case 'error':
      return { ...state, status: 'error', error: event.message };
    case 'done':
      return { ...state, status: 'done' };
  }
}
