import { EMPTY_TRANSCRIPT, appendDelta, type TranscriptDelta, type TranscriptLine } from './transcript';
/**
 * The voice state and its reducer (design section 4, requirement 22). The controller holds one state value and
 * the panel reads it. The panel turns the codes into sentences, so a language switch needs no new events.
 */
export type VoicePhase = 'off' | 'checking' | 'connecting' | 'live' | 'stopping';
/** A message code. Errors are shown with role="alert"; info is a plain note (design section 7). */
export type VoiceMessageCode =
  | 'not_configured'
  | 'no_access'
  | 'limit'
  | 'daily_limit'
  | 'busy'
  | 'mic_denied'
  | 'mic_missing'
  | 'unsupported'
  | 'connect_timeout'
  | 'unavailable'
  | 'connection_lost'
  | 'service_error'
  | 'stopped_idle'
  | 'stopped_cap'
  | 'run_cancelled';
export interface VoiceMessage {
  kind: 'error' | 'info';
  code: VoiceMessageCode;
}
export interface VoiceState {
  phase: VoicePhase;
  muted: boolean;
  /** GPT-Live is talking (an output transcript arrived recently). */
  speaking: boolean;
  /** An agent run started by voice is active. */
  working: boolean;
  /** A request is held until the agent is free (requirement 16). */
  waiting: boolean;
  lines: readonly TranscriptLine[];
  nextLineId: number;
  message: VoiceMessage | null;
  /** Seconds since `session.started`, updated once a second while live. */
  elapsedS: number;
  /** Used seconds from `session.closed`, or null when unknown (requirement 25, 33). */
  usedS: number | null;
  capWarning: boolean;
  /** The microphone's device name while live (voice decision 19), or null. */
  micLabel: string | null;
  /** True when no input transcript arrived 20 s after `session.started` (voice decision 19). */
  micHint: boolean;
}
/** The one status the panel shows (requirement 22). The notice is a UI layer and has no status of its own. */
export type VisibleStatus =
  | 'off'
  | 'asking'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'working'
  | 'waiting'
  | 'muted'
  | 'stopping';
export const INITIAL_VOICE_STATE: VoiceState = {
  phase: 'off',
  muted: false,
  speaking: false,
  working: false,
  waiting: false,
  lines: EMPTY_TRANSCRIPT.lines,
  nextLineId: EMPTY_TRANSCRIPT.nextId,
  message: null,
  elapsedS: 0,
  usedS: null,
  capWarning: false,
  micLabel: null,
  micHint: false,
};
export type VoiceAction =
  /** A new start: the transcript of the last session is cleared and the phase becomes 'checking'. */
  | { type: 'start' }
  | { type: 'phase'; phase: VoicePhase }
  | { type: 'delta'; delta: TranscriptDelta }
  | { type: 'muted'; muted: boolean }
  | { type: 'speaking'; speaking: boolean }
  | { type: 'working'; working: boolean }
  | { type: 'waiting'; waiting: boolean }
  | { type: 'message'; message: VoiceMessage | null }
  | { type: 'elapsed'; elapsedS: number }
  | { type: 'cap-warning' }
  | { type: 'mic-label'; label: string | null }
  | { type: 'mic-hint'; hint: boolean }
  /** The session is over. The transcript stays visible until the next start. */
  | { type: 'ended'; usedS: number | null; message: VoiceMessage | null };
export function voiceReducer(state: VoiceState, action: VoiceAction): VoiceState {
  switch (action.type) {
    case 'start':
      return {
        ...state,
        phase: 'checking',
        muted: false,
        speaking: false,
        working: false,
        waiting: false,
        lines: [],
        nextLineId: INITIAL_VOICE_STATE.nextLineId,
        message: null,
        elapsedS: 0,
        usedS: null,
        capWarning: false,
        micLabel: null,
        micHint: false,
      };
    case 'phase':
      return state.phase === action.phase ? state : { ...state, phase: action.phase };
    case 'delta': {
      const next = appendDelta({ lines: state.lines, nextId: state.nextLineId }, action.delta);
      if (next.lines === state.lines) return state;
      return { ...state, lines: next.lines, nextLineId: next.nextId };
    }
    case 'muted':
      return state.muted === action.muted ? state : { ...state, muted: action.muted };
    case 'speaking':
      return state.speaking === action.speaking ? state : { ...state, speaking: action.speaking };
    case 'working':
      return state.working === action.working ? state : { ...state, working: action.working };
    case 'waiting':
      return state.waiting === action.waiting ? state : { ...state, waiting: action.waiting };
    case 'message':
      return { ...state, message: action.message };
    case 'elapsed':
      return state.elapsedS === action.elapsedS ? state : { ...state, elapsedS: action.elapsedS };
    case 'cap-warning':
      return state.capWarning ? state : { ...state, capWarning: true };
    case 'mic-label':
      return state.micLabel === action.label ? state : { ...state, micLabel: action.label };
    case 'mic-hint':
      return state.micHint === action.hint ? state : { ...state, micHint: action.hint };
    case 'ended':
      return {
        ...state,
        phase: 'off',
        muted: false,
        speaking: false,
        working: false,
        waiting: false,
        capWarning: false,
        micLabel: null,
        micHint: false,
        usedS: action.usedS,
        message: action.message,
      };
  }
}
/** The status the panel shows. Mute outranks the activity while live, so a muted microphone is always visible. */
export function visibleStatus(state: VoiceState): VisibleStatus {
  switch (state.phase) {
    case 'off':
      return 'off';
    case 'checking':
      return 'asking';
    case 'connecting':
      return 'connecting';
    case 'stopping':
      return 'stopping';
    case 'live':
      if (state.muted) return 'muted';
      if (state.working) return 'working';
      if (state.waiting) return 'waiting';
      if (state.speaking) return 'speaking';
      return 'listening';
  }
}
