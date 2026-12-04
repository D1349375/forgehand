import type { AgentTurn, DetailMode } from '../../shared/agent';
import type { BodySnapshot } from '../../shared/body';
import type { PrinterProfile } from '../../shared/printer';
import type { Workspace } from '../../shared/workspace';
import type { Lang } from '../../shared/i18n/lang';
import { AGENT_UI } from '../i18n/agent';

/** The workbench state a run starts from. */
export interface RunSnapshot {
  workspace: Workspace;
  tryOn: boolean;
  cameraOn: boolean;
  /** The measurement of the worn object, only while body fit is on (body-fit R65). Numbers only. */
  body?: BodySnapshot;
  /** The user's printer tolerances, so the server's joint checks match the browser's. */
  printer?: PrinterProfile;
  /** The detail switch (design-fidelity R23); left out of the request when absent, which the server reads as concept. */
  detail?: DetailMode;
}

/** Most previous turns sent for context (matches the server's `history` limit). */
export const HISTORY_TURN_LIMIT = 10;

/**
 * The `/api/agent` request body: the whole workspace (objects, active object,
 * selection, explode) plus the try-on flags, the printer profile and the detail mode when given and only the latest turns.
 */
export function buildAgentRequest(instruction: string, snapshot: RunSnapshot, turns: AgentTurn[], requestId: string) {
  return {
    instruction: instruction.trim(),
    requestId,
    workspace: snapshot.workspace,
    tryOn: snapshot.tryOn,
    cameraOn: snapshot.cameraOn,
    history: turns.slice(-HISTORY_TURN_LIMIT),
    ...(snapshot.printer ? { printer: snapshot.printer } : {}),
    ...(snapshot.detail ? { detail: snapshot.detail } : {}),
    ...(snapshot.body ? { body: snapshot.body } : {}),
  };
}

/**
 * The message for a response that is not an event stream (a 400 or 429 JSON
 * body from the server). Only a string `error.message` is shown; anything else
 * becomes a fixed message in `lang`.
 */
export function errorMessageFromBody(body: unknown, status: number, lang: Lang): string {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof message === 'string' && message.trim()) return message;
  return status === 429 ? AGENT_UI[lang].busy : AGENT_UI[lang].serviceIncomplete;
}
