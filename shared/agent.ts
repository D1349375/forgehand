import { z } from 'zod';
import { AGENT_TEXT } from './i18n/agent';
import type { Lang } from './i18n/lang';
import { FaceIdSchema, JointMethodSchema, JointNeedsSchema, JointSchema, MAX_JOINTS } from './joint';
import { ExportScopeSchema } from './export-plan';
import { MaterialIdSchema } from './materials';
import { DetailModeSchema, type DetailMode } from './edit';
import { BodySnapshotSchema, FitSummarySchema, type BodySnapshot } from './body';
import { PartIdSchema, PartSchema } from './model';
import { DEFAULT_PRINTER_PROFILE, PrinterProfileSchema, type PrinterProfile } from './printer';
import {
  ObjectIdSchema, ObjectTransformSchema, WorkspaceChangeSchema, WorkspaceError, validateWorkspace,
  type Workspace,
} from './workspace';

/**
 * Agent contract — the Zod authority shared by server and client, mirroring
 * `model.ts` / `edit.ts`. The schema sent to the model is fixed: a strict
 * object (every property `required`, optionals `null`) whose tool calls are
 * `{ tool, argsJson }`, so it does not grow with the tool count. Each tool
 * parses `argsJson` with its own schema in `server/tools/`. `validateAgentStep`
 * then does the type/calls/reply consistency checks a JSON-Schema union could
 * not express portably; it does not check tool names or arguments.
 */

const text = z.string().trim().min(1).max(500);
const partId = PartIdSchema;
/** Part id format, shared with the tools that take part ids as arguments. */
export { PartIdSchema };
const primitive = PartSchema.shape.primitive;

// ----- AgentStep (model-facing) -----

// The step schema does not grow with the tool count: a call is a tool name plus a
// JSON-encoded argument object. The tool registry (server/tools) owns the name
// check and each tool's argument schema; a bad call comes back as a ToolError.
export const ToolCallSchema = z.strictObject({
  tool: z.string().trim().min(1).max(64),
  argsJson: z.string().max(8000),
  reason: z.string().trim().min(1).max(300).nullable(),
});

export const AgentStepSchema = z.strictObject({
  type: z.enum(['tool_calls', 'final']),
  note: z.string().trim().min(1).max(500).nullable(),
  reply: z.string().trim().min(1).max(2000).nullable(),
  calls: z.array(ToolCallSchema).min(1).max(8).nullable(),
});

export type ToolCall = z.infer<typeof ToolCallSchema>;

// ----- ToolResult -----

/**
 * What a tool changed: a workspace change plus the try-on flag. Sent whole in
 * the `state` event; the `result` event nulls an `add` or `model` object change.
 */
export const StateChangeSchema = z.strictObject({
  ...WorkspaceChangeSchema.shape,
  tryOn: z.boolean().nullable(),
  /** Session state like `tryOn`: asks the browser to open the export dialog with this scope. Absent or null means no change. */
  exportDialog: ExportScopeSchema.nullable().optional(),
  /** Session state like `tryOn`: true hides the camera image, false shows it. Absent or null means no change. */
  cameraHidden: z.boolean().nullable().optional(),
  /** Session state like `tryOn`: the object worn on the wrist (`wrist`) or none (`off`). Absent or null means no change. */
  bodyFit: z.strictObject({
    anchor: z.enum(['wrist', 'off']),
    objectId: ObjectIdSchema.nullable(),
  }).nullable().optional(),
});
export type StateChange = z.infer<typeof StateChangeSchema>;

export const ToolResultSchema = z.strictObject({
  tool: z.string().trim().min(1).max(64),
  ok: z.boolean(),
  summary: z.string().trim().min(1).max(1000),
  // Per-tool detail, validated by the matching detail schema below. NEVER a full ModelSpec.
  detail: z.unknown().nullable(),
  stateChange: StateChangeSchema.nullable(),
});

export type ToolResult = z.infer<typeof ToolResultSchema>;

// ----- Per-tool detail schemas -----

export const GenerateDesignDetailSchema = z.strictObject({
  source: z.string().min(1).max(100),
  providerModel: z.string().min(1).max(100),
  status: z.enum(['ready', 'approximation', 'unsupported']),
  objectId: ObjectIdSchema.nullable(), // set when the object was added
});
export type GenerateDesignDetail = z.infer<typeof GenerateDesignDetailSchema>;

export const EditDesignDetailSchema = z.strictObject({
  objectId: ObjectIdSchema,
  changes: z.strictObject({
    added: z.array(partId).max(64),
    updated: z.array(partId).max(64),
    removed: z.array(partId).max(64),
  }),
  explanation: z.string().trim().min(1).max(2000),
});
export type EditDesignDetail = z.infer<typeof EditDesignDetailSchema>;

const PartSummarySchema = z.strictObject({
  id: partId,
  name: text,
  primitive,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  parentId: partId.nullable(),
});

export const SelectPartsDetailSchema = z.strictObject({
  objectId: ObjectIdSchema,
  selection: z.array(partId).max(64),
});
export type SelectPartsDetail = z.infer<typeof SelectPartsDetailSchema>;

export const ObjectSummarySchema = z.strictObject({
  id: ObjectIdSchema,
  name: text,
  partCount: z.number().int().nonnegative(),
  position: ObjectTransformSchema.shape.position,
  rotation: ObjectTransformSchema.shape.rotation,
  active: z.boolean(),
  material: MaterialIdSchema.nullable(),
});
export type ObjectSummary = z.infer<typeof ObjectSummarySchema>;

const JointSideSummarySchema = z.strictObject({
  objectId: ObjectIdSchema,
  objectName: text,
  partId,
  partName: text,
  face: FaceIdSchema,
});

/** A joint in the short form `get_project_state` lists: both sides with names, method, needs and finding codes. */
export const JointSummarySchema = z.strictObject({
  id: ObjectIdSchema,
  a: JointSideSummarySchema,
  b: JointSideSummarySchema,
  method: JointMethodSchema,
  needs: JointNeedsSchema,
  confirmed: z.boolean(),
  findings: z.array(z.string().min(1).max(40)).max(20),
});
export type JointSummary = z.infer<typeof JointSummarySchema>;

export const GetProjectStateDetailSchema = z.strictObject({
  objects: z.array(ObjectSummarySchema).max(8),
  joints: z.array(JointSummarySchema).max(MAX_JOINTS),
  activeObjectId: ObjectIdSchema.nullable(),
  // The object the read describes: the given or the active one. Null on an empty workspace.
  target: z.strictObject({
    objectId: ObjectIdSchema,
    parts: z.array(PartSummarySchema).max(64),
    selection: z.array(partId).max(64),
    explode: z.number().min(0).max(1),
  }).nullable(),
  tryOn: z.boolean(),
});
export type GetProjectStateDetail = z.infer<typeof GetProjectStateDetailSchema>;

export const ExplodeViewDetailSchema = z.strictObject({ objectId: ObjectIdSchema, amount: z.number().min(0).max(1) });
export type ExplodeViewDetail = z.infer<typeof ExplodeViewDetailSchema>;

/** For `set_active_object`, `set_transform` and `remove_object` (Task 7). */
export const ObjectToolDetailSchema = z.strictObject({
  objectId: ObjectIdSchema,
  activeObjectId: ObjectIdSchema.nullable(),
  transform: ObjectTransformSchema.nullable(),
});
export type ObjectToolDetail = z.infer<typeof ObjectToolDetailSchema>;

/** For `pull_out_part`: what was pulled out of which object, and whether it stayed in place because a joint holds it. */
export const PullOutDetailSchema = z.strictObject({
  objectId: ObjectIdSchema,
  partId,
  newObjectId: ObjectIdSchema,
  partIds: z.array(partId).max(64),
  inPlace: z.boolean(),
  jointsMoved: z.number().int().nonnegative(),
});
export type PullOutDetail = z.infer<typeof PullOutDetailSchema>;

/** For `create_joint` and `update_joint`: the joint, what the rules recommend for it and what the checks found. */
export const JointToolDetailSchema = z.strictObject({
  jointId: ObjectIdSchema,
  joint: JointSchema,
  recommendation: z.array(z.strictObject({
    method: JointMethodSchema,
    ok: z.boolean(),
    reasons: z.array(z.string().min(1).max(300)).max(8),
  })).max(4),
  findings: z.array(z.strictObject({
    severity: z.enum(['error', 'warning', 'info']),
    code: z.string().min(1).max(40),
    message: z.string().min(1).max(300),
  })).max(20),
  derived: z.string().max(300),
});
export type JointToolDetail = z.infer<typeof JointToolDetailSchema>;

export const AttachToBodyDetailSchema = z.strictObject({
  anchor: z.enum(['wrist', 'off']),
  /** The object worn on the wrist, or null when body fit is off. */
  objectId: ObjectIdSchema.nullable(),
  cameraOn: z.boolean(),
  message: z.string().trim().min(1).max(500),
});
export type AttachToBodyDetail = z.infer<typeof AttachToBodyDetailSchema>;
/** The result of `fit_to_body`: the fit before and after, both computed by the shared fit functions (body-fit R68). */
export const FitToBodyDetailSchema = z.strictObject({
  objectId: ObjectIdSchema,
  method: z.enum(['resize', 'edit']),
  before: FitSummarySchema,
  /** Null when the change was not applied. */
  after: FitSummarySchema.nullable(),
  /** Number of parts that changed. */
  changes: z.number().int().min(0).max(10000),
  message: z.string().trim().min(1).max(1000),
});
export type FitToBodyDetail = z.infer<typeof FitToBodyDetailSchema>;

export const SetCameraImageDetailSchema = z.strictObject({
  visible: z.boolean(),
  cameraOn: z.boolean(),
  message: z.string().trim().min(1).max(500),
});
export type SetCameraImageDetail = z.infer<typeof SetCameraImageDetailSchema>;

export const ToolErrorDetailSchema = z.strictObject({
  code: z.string().min(1).max(64),
  message: z.string().trim().min(1).max(1000),
});
export type ToolErrorDetail = z.infer<typeof ToolErrorDetailSchema>;

// Deferred (Task 9); defined now so the enum/detail set is complete.
export const EstimateDetailSchema = z.strictObject({
  totalKg: z.number().nonnegative(),
  totalCost: z.number().nonnegative(),
  perPart: z.array(z.strictObject({ id: partId, kg: z.number().nonnegative(), cost: z.number().nonnegative() })).max(64),
});
export type EstimateDetail = z.infer<typeof EstimateDetailSchema>;

export const FeasibilityDetailSchema = z.strictObject({
  issues: z.array(z.strictObject({
    severity: z.enum(['warning', 'error']),
    partId: partId.nullable(),
    message: z.string().trim().min(1).max(500),
  })).max(64),
});
export type FeasibilityDetail = z.infer<typeof FeasibilityDetailSchema>;

// ----- Request, turns, history -----

export const AgentTurnSchema = z.strictObject({
  instruction: z.string().trim().min(1).max(4000),
  reply: z.string().trim().min(1).max(2000),
});
export type AgentTurn = z.infer<typeof AgentTurnSchema>;

export const AgentRequestSchema = z.strictObject({
  instruction: z.string().trim().min(1).max(4000),
  requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  // A missing key or an explicit `undefined` is a structural error (INVALID_REQUEST).
  // Any other value is checked by `validateWorkspace` in `validateAgentRequest`.
  workspace: z.unknown().refine(value => value !== undefined, { message: 'workspace is required.' }),
  tryOn: z.boolean(),
  cameraOn: z.boolean(),
  history: z.array(AgentTurnSchema).max(10),
  // The user's printer tolerances, so the server's joint checks match the browser's. Optional: the default profile applies.
  printer: PrinterProfileSchema.optional(),
  // How detailed the models of this request are (design-fidelity R20). A missing value means concept mode.
  detail: DetailModeSchema.optional(),
  // The measurement of the object worn on the wrist, sent while body fit is on (body-fit R65). Never an image.
  body: BodySnapshotSchema.optional(),
});

export { DetailModeSchema, type DetailMode };

/** Distinguishes request-validation failures so the route can map them to HTTP codes. */
export class AgentRequestError extends Error {
  constructor(public code: 'INVALID_WORKSPACE', message: string) {
    super(message);
    this.name = 'AgentRequestError';
  }
}

export interface AgentRequest {
  instruction: string;
  requestId: string;
  workspace: Workspace;
  tryOn: boolean;
  cameraOn: boolean;
  history: AgentTurn[];
  /** Always set by `validateAgentRequest`; a request built by hand may leave it out (the default profile applies). */
  printer?: PrinterProfile;
  /** Always set by validateAgentRequest (concept when the request leaves it out); a request built by hand may omit it. */
  detail?: DetailMode;
  /** The body-fit measurement while body fit is on (body-fit R65). Passed through as sent; the tools recompute the fit. */
  body?: BodySnapshot;
}

/**
 * Parses the request, then validates the workspace with `validateWorkspace`.
 * A workspace failure throws `AgentRequestError('INVALID_WORKSPACE')` with a
 * fixed message (no ids, no schema text); Zod throws for structural failures.
 * A request without `printer` gets the default profile.
 */
export function validateAgentRequest(input: unknown): AgentRequest {
  const raw = AgentRequestSchema.parse(input);
  let workspace: Workspace;
  try { workspace = validateWorkspace(raw.workspace); }
  catch (error) {
    if (error instanceof WorkspaceError) throw new AgentRequestError('INVALID_WORKSPACE', AGENT_TEXT['zh-TW'].invalidWorkspaceRequest);
    throw error;
  }
  return { ...raw, workspace, printer: raw.printer ?? { ...DEFAULT_PRINTER_PROFILE }, detail: raw.detail ?? 'concept' };
}

// ----- AgentStep validation -----

export interface AgentToolCalls {
  type: 'tool_calls';
  note: string | null;
  calls: ToolCall[];
  reply: null;
}
export interface AgentFinal {
  type: 'final';
  note: null;
  reply: string;
  calls: null;
}
export type AgentStep = AgentToolCalls | AgentFinal;

export function validateAgentStep(input: unknown): AgentStep {
  const raw = AgentStepSchema.parse(input);
  if (raw.type === 'tool_calls') {
    // Internal text in English (R57): the loop retries on a validation failure, and the user never reads it.
    if (raw.calls === null || raw.calls.length === 0) throw new Error('tool_calls must include at least one tool call.');
    if (raw.reply !== null) throw new Error('tool_calls cannot include a final reply.');
    // Tool names and argument shapes are checked per tool by runTool (server/agent-tools.ts).
    return { type: 'tool_calls', note: raw.note, calls: raw.calls, reply: null };
  }
  if (raw.reply === null) throw new Error('final must include a final reply.');
  if (raw.calls !== null) throw new Error('final cannot include tool calls.');
  // A stray note on a final step is harmless; drop it rather than cost a retry round.
  return { type: 'final', note: null, reply: raw.reply, calls: null };
}

// ----- JSON schema for model-facing structured output -----

export function agentJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(AgentStepSchema, { target: 'draft-7' });
  const { $schema: _dialect, ...portable } = schema;
  return portable;
}

// ----- SSE event helpers -----

export const AGENT_EVENTS = ['status', 'tool', 'result', 'state', 'final', 'error', 'done'] as const;

// Payloads of the simple events, so the client parses them with the same authority.
// `result` uses ToolResultSchema and `state` uses StateChangeSchema.
export const StatusEventSchema = z.strictObject({ note: z.string().nullable() });
/** The label of a tool call the server does not know, in one language (english-ui R13). */
export const unknownToolLabel = (lang: Lang): string => AGENT_TEXT[lang].unknownTool;

/** The Traditional Chinese label; `unknownToolLabel` gives any language. */
export const UNKNOWN_TOOL_LABEL = AGENT_TEXT['zh-TW'].unknownTool;
export const ToolEventSchema = z.strictObject({ tool: z.string().min(1).max(64), label: z.string().min(1).max(40), argsJson: z.string() });
export const FinalEventSchema = z.strictObject({ reply: z.string().min(1) });
export const ErrorEventSchema = z.strictObject({ message: z.string().min(1) });
export type AgentEventName = (typeof AGENT_EVENTS)[number];

export function serializeSseEvent(name: AgentEventName, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}
