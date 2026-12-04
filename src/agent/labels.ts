import type { Lang } from '../../shared/i18n/lang';
import { AGENT_UI } from '../i18n/agent';
/** What a finished tool left in the log: its outcome, the server's summary, and the error code when it failed. */
export interface ToolLine {
  ok: boolean | null;
  summary?: string;
  code?: string;
}
/**
 * The line shown for a finished tool, in `lang`. The tool result's own `summary` is used, except for failure kinds that are
 * written for the model (they name tools, arguments or ids): those get a plain explanation instead (english-ui R21).
 * Tool labels come from the server's `tool` event, not from this file.
 */
export function resultText(result: ToolLine, lang: Lang): string {
  if (result.ok === false) {
    if (result.code === 'UNKNOWN_TOOL') return AGENT_UI[lang].unknownStep;
    if (result.code === 'INVALID_ARGS') return AGENT_UI[lang].invalidArgs;
    if (result.code === 'UNKNOWN_OBJECT') return AGENT_UI[lang].unknownObject;
  }
  return result.summary ?? '';
}
