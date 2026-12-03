import { LINE_GAP_MS, MAX_LINES } from '../../shared/voice';
/**
 * The live transcript (requirement 23, design section 4). Pure: every function returns new arrays and
 * new line objects, and never changes the lines it was given.
 */
export type TranscriptSide = 'user' | 'assistant';
export interface TranscriptLine {
  id: number;
  side: TranscriptSide;
  text: string;
  startMs: number | null;
  endMs: number | null;
}
export interface TranscriptDelta {
  side: TranscriptSide;
  /** A fragment exactly as the service sent it. Spaces and repeated words are kept (gpt-live-sources, live conversations guide). */
  text: string;
  startMs: number | null;
  endMs: number | null;
}
export interface TranscriptState {
  lines: readonly TranscriptLine[];
  /** The id the next new line gets. Ids only grow, so React keys stay unique after old lines drop out. */
  nextId: number;
}
export const EMPTY_TRANSCRIPT: TranscriptState = { lines: [], nextId: 1 };
/**
 * Adds one delta. A delta joins the last line when it has the same speaker and comes no more than
 * LINE_GAP_MS after that line's last delta. Otherwise it starts a line. Text is joined as received, with no
 * space added, so Chinese text stays unspaced. An empty delta changes nothing. At most MAX_LINES lines are kept.
 */
export function appendDelta(state: TranscriptState, delta: TranscriptDelta): TranscriptState {
  if (delta.text === '') return state;
  const last = state.lines[state.lines.length - 1];
  const joins = last !== undefined
    && last.side === delta.side
    && !hasGap(last.endMs, delta.startMs);
  if (last !== undefined && joins) {
    const merged: TranscriptLine = {
      id: last.id,
      side: last.side,
      text: last.text + delta.text,
      startMs: last.startMs,
      endMs: delta.endMs ?? last.endMs,
    };
    return { lines: [...state.lines.slice(0, -1), merged], nextId: state.nextId };
  }
  const line: TranscriptLine = {
    id: state.nextId,
    side: delta.side,
    text: delta.text,
    startMs: delta.startMs,
    endMs: delta.endMs,
  };
  const lines = [...state.lines, line].slice(-MAX_LINES);
  return { lines, nextId: state.nextId + 1 };
}
/** A gap is more than LINE_GAP_MS between the last delta's end and the next delta's start. Unknown times join. */
function hasGap(previousEndMs: number | null, nextStartMs: number | null): boolean {
  if (previousEndMs === null || nextStartMs === null) return false;
  return nextStartMs - previousEndMs > LINE_GAP_MS;
}
