import type { BodySnapshot } from '../shared/body';
import type { DetailMode, ToolCall, ToolResult } from '../shared/agent';
import type { Lang } from '../shared/i18n/lang';
import type { PrinterProfile } from '../shared/printer';
import type { Workspace } from '../shared/workspace';
import type { ModelProvider } from './provider';
import { fail, langOf } from './tools/helpers';
import { argKeys, argsShapeText, getTool, listTools } from './tools';
import { TOOL_TEXT } from './i18n/tools';
import { joinList, quote } from '../shared/i18n/format';

export { fail, noModel, ok } from './tools/helpers';

/**
 * Single entry point for tool execution. Tools are defined in `server/tools/`
 * (one file each) and registered by importing `./tools`; this module holds the
 * working-copy type, re-exports the result helpers, and dispatches.
 */

/**
 * Server-side working copy for the duration of one agent run. `runTool` reads
 * this but does NOT mutate it — the loop applies each result's `stateChange`
 * between tool calls, so a multi-call round sees earlier calls' effects.
 */
export interface AgentWorkingState {
  workspace: Workspace;
  tryOn: boolean;
  cameraOn: boolean;
  /** The user's printer tolerances for the joint checks; the default profile when absent. */
  printer?: PrinterProfile;
  /** The language the request asked for; zh-TW when absent. Read it with `langOf(state)`. */
  lang?: Lang;
  /** How detailed the models of this run are (design-fidelity R20); concept when absent. Read it with `detailOf(state)`. */
  detail?: DetailMode;
  /** The body-fit measurement of the request while body fit is on (body-fit R65); null or absent when it is not. */
  body?: BodySnapshot | null;
}

/** Sources of ids and time for tools that create objects; tests inject fixed ones. */
export interface ToolEnv {
  newObjectId?: () => string;
  now?: () => string;
}

/**
 * Runs one tool call against the working copy. Looks the tool up in the
 * registry, parses `argsJson` with the tool's own schema, then calls the tool.
 * An unknown tool or bad arguments return a structured `ToolError` rather than
 * throwing (req 16). An abort or `GenerationError` from `provider.run` inside a
 * tool is NOT caught here — it propagates and ends the run.
 */
export async function runTool(
  call: ToolCall,
  state: AgentWorkingState,
  provider: ModelProvider,
  signal: AbortSignal,
  env: ToolEnv = {},
): Promise<ToolResult> {
  // Tool results are rendered in the language of the run (english-ui R21, R22).
  const lang = langOf(state);
  const text = TOOL_TEXT[lang].common;
  const tool = getTool(call.tool);
  if (!tool) {
    const names = joinList(lang, listTools({ scope: 'project', side: 'server' }).map(entry => entry.name));
    return fail(call.tool, 'UNKNOWN_TOOL', text.unknownTool({ name: quote(lang, call.tool), tools: names }));
  }

  const signature = `${tool.name}(${argsShapeText(tool.args)})`;
  const invalid = (reason: string) =>
    fail(call.tool, 'INVALID_ARGS', text.invalidArgs({ tool: quote(lang, tool.name), reason, signature }));

  let raw: unknown;
  try {
    raw = JSON.parse(call.argsJson);
  } catch {
    return invalid(text.argReason.notJson);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid(text.argReason.notObject);
  }

  const parsed = tool.args.safeParse(raw);
  if (!parsed.success) {
    // Never forward Zod's message text (it can echo model-supplied values); name
    // only keys the tool's own schema declares.
    const issue = parsed.error.issues[0];
    const key = issue?.path[0];
    const declared = typeof key === 'string' && argKeys(tool.args).includes(key);
    if (issue?.code === 'unrecognized_keys') return invalid(text.argReason.unknownKey);
    if (declared && !Object.hasOwn(raw, key)) return invalid(text.argReason.missingArg({ key: String(key) }));
    if (declared) return invalid(text.argReason.badValue({ key: String(key) }));
    return invalid(text.argReason.badFormat);
  }
  return tool.run(parsed.data, {
    state,
    provider,
    newObjectId: env.newObjectId ?? (() => crypto.randomUUID()),
    now: env.now ?? (() => new Date().toISOString()),
  }, signal);
}
