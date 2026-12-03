import { z } from 'zod';
import { MODEL_TEXT } from './i18n/model';
import { joinList } from './i18n/format';
import type { Lang } from './i18n/lang';
import { PartSchema, validateModel, type ModelSpec, type Part } from './model';

const text = z.string().trim().min(1).max(500);
const partId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);

/**
 * An AI edit returns only the parts that change. `upsert` carries the whole
 * part (structured output requires every field), `remove` carries none.
 * Model-level fields are null when unchanged, otherwise the full new value.
 */
export const EditOperationSchema = z.strictObject({
  op: z.enum(['upsert', 'remove']),
  partId,
  part: PartSchema.nullable(),
});

export const EditPlanSchema = z.strictObject({
  status: z.enum(['applied', 'clarify', 'unsupported']),
  explanation: z.string().trim().min(1).max(2000),
  operations: z.array(EditOperationSchema).max(64),
  name: text.nullable(),
  summary: z.string().trim().min(1).max(2000).nullable(),
  assumptions: z.array(text).max(20).nullable(),
});

export type EditOperation = z.infer<typeof EditOperationSchema>;
export type EditPlan = z.infer<typeof EditPlanSchema>;

export interface EditChanges { added: string[]; updated: string[]; removed: string[]; modelFields: boolean }
export interface AppliedEdit { model: ModelSpec; changes: EditChanges }

/**
 * How much the model should invent (design-fidelity R18 to R20): concept is the default and today's behaviour,
 * detailed adds the typical internals of the product category. Shared by generation, edits and the agent.
 */
export const DetailModeSchema = z.enum(['concept', 'detailed']);
export type DetailMode = z.infer<typeof DetailModeSchema>;

export const EditRequestSchema = z.strictObject({
  instruction: z.string().trim().min(1).max(4000),
  requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  model: z.unknown(),
  selectedPartIds: z.array(partId).max(64),
  /** Absent means concept mode (design-fidelity R20). */
  detail: DetailModeSchema.optional(),
});

export interface EditResult { plan: EditPlan; source: 'codex' | 'claude' | 'openai'; model: string; elapsedMs: number; requestId: string }
export const EditResultSchema = z.strictObject({
  plan: EditPlanSchema,
  source: z.enum(['codex', 'claude', 'openai']),
  model: z.string().min(1).max(100),
  elapsedMs: z.number().nonnegative(),
  requestId: z.string().min(1).max(100),
});

export type EditErrorCode =
  | 'CONFIRM_WITH_EDITS' | 'DUPLICATE_OPERATION' | 'REMOVE_WITH_PART' | 'UPSERT_WITHOUT_PART' | 'NOT_APPLIED'
  | 'REMOVE_UNKNOWN_PART' | 'ORPHAN' | 'NO_PARTS' | 'NO_CHANGE' | 'INVALID_RESULT';

/** What an edit error names: a part id, or a part name (user content). Only some codes use either. */
export interface EditErrorParams { id?: string; name?: string }

/**
 * The text of an edit error in one language (english-ui R13, R46). `INVALID_RESULT` is always the fixed text:
 * the validator's own message is not shown.
 */
export function editErrorText(error: { code: EditErrorCode; params: EditErrorParams }, lang: Lang): string {
  const words = MODEL_TEXT[lang].edit;
  const id = error.params.id ?? '';
  switch (error.code) {
    case 'CONFIRM_WITH_EDITS': return words.confirmWithEdits;
    case 'DUPLICATE_OPERATION': return words.duplicateOperation({ id });
    case 'REMOVE_WITH_PART': return words.removeWithPart;
    case 'UPSERT_WITHOUT_PART': return words.upsertWithoutPart;
    case 'NOT_APPLIED': return words.notApplied;
    case 'REMOVE_UNKNOWN_PART': return words.removeUnknownPart({ id });
    case 'ORPHAN': return words.orphan({ name: error.params.name ?? '' });
    case 'NO_PARTS': return words.noParts;
    case 'NO_CHANGE': return words.noChange;
    case 'INVALID_RESULT': return words.invalidResult;
  }
}

/** A failed edit. `code` is the machine value; the message is the Traditional Chinese text. */
export class EditError extends Error {
  constructor(readonly code: EditErrorCode, readonly params: EditErrorParams = {}) {
    super(editErrorText({ code, params }, 'zh-TW'));
    this.name = 'EditError';
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Structural checks that do not depend on a particular model. */
export function validateEditPlan(input: unknown): EditPlan {
  const plan = EditPlanSchema.parse(input);
  if (plan.status !== 'applied') {
    if (plan.operations.length || plan.name || plan.summary || plan.assumptions) throw new EditError('CONFIRM_WITH_EDITS');
    return plan;
  }
  const seen = new Set<string>();
  for (const operation of plan.operations) {
    if (seen.has(operation.partId)) throw new EditError('DUPLICATE_OPERATION', { id: operation.partId });
    seen.add(operation.partId);
    if (operation.op === 'remove' && operation.part !== null) throw new EditError('REMOVE_WITH_PART');
    if (operation.op === 'upsert' && (operation.part === null || operation.part.id !== operation.partId)) throw new EditError('UPSERT_WITHOUT_PART');
  }
  return plan;
}

/**
 * Applies a validated plan to a model. The result passes the same validation
 * as a freshly generated model; any failure leaves the input untouched.
 */
export function applyEditPlan(model: ModelSpec, input: EditPlan): AppliedEdit {
  const plan = validateEditPlan(input);
  if (plan.status !== 'applied') throw new EditError('NOT_APPLIED');
  const parts = model.parts.map(part => ({ ...part }));
  const index = new Map(parts.map((part, position) => [part.id, position]));
  const changes: EditChanges = { added: [], updated: [], removed: [], modelFields: false };
  const removed = new Set<string>();
  for (const operation of plan.operations) {
    const position = index.get(operation.partId);
    if (operation.op === 'remove') {
      if (position === undefined) throw new EditError('REMOVE_UNKNOWN_PART', { id: operation.partId });
      removed.add(operation.partId);
      changes.removed.push(operation.partId);
    } else if (position === undefined) {
      parts.push(operation.part!);
      index.set(operation.partId, parts.length - 1);
      changes.added.push(operation.partId);
    } else if (!same(parts[position], operation.part)) {
      parts[position] = operation.part!;
      changes.updated.push(operation.partId);
    }
  }
  const next: ModelSpec = {
    ...model,
    name: plan.name ?? model.name,
    summary: plan.summary ?? model.summary,
    assumptions: plan.assumptions ?? model.assumptions,
    parts: parts.filter(part => !removed.has(part.id)),
  };
  changes.modelFields = next.name !== model.name || next.summary !== model.summary || !same(next.assumptions, model.assumptions);
  const orphan = next.parts.find(part => part.parentId !== null && removed.has(part.parentId));
  if (orphan) throw new EditError('ORPHAN', { name: orphan.name });
  if (!next.parts.length) throw new EditError('NO_PARTS');
  if (!changes.added.length && !changes.updated.length && !changes.removed.length && !changes.modelFields) {
    throw new EditError('NO_CHANGE');
  }
  try { return { model: validateModel(next), changes }; }
  catch { throw new EditError('INVALID_RESULT'); }
}

/**
 * Parts an edit plan would overwrite that were changed locally after the
 * request was sent. Comparing against the request's base model means a
 * manual adjustment is never silently replaced by an older AI answer.
 */
export function editConflicts(base: ModelSpec, current: ModelSpec, plan: EditPlan): Part[] {
  const before = new Map(base.parts.map(part => [part.id, part]));
  const now = new Map(current.parts.map(part => [part.id, part]));
  const conflicts: Part[] = [];
  for (const operation of plan.operations) {
    const original = before.get(operation.partId), latest = now.get(operation.partId);
    if (original && !same(original, latest)) conflicts.push(latest ?? original);
    else if (!original && latest) conflicts.push(latest);
  }
  return conflicts;
}

/** Human-readable change summary, in the language of the call (english-ui R13). Part names are user content. */
export function describeChanges(before: ModelSpec, after: ModelSpec, changes: EditChanges, lang: Lang): string {
  const name = (model: ModelSpec, id: string) => model.parts.find(part => part.id === id)?.name ?? id;
  const words = MODEL_TEXT[lang].changes;
  const lines: string[] = [];
  if (changes.added.length) lines.push(words.added({ names: joinList(lang, changes.added.map(id => name(after, id))) }));
  if (changes.updated.length) lines.push(words.updated({ names: joinList(lang, changes.updated.map(id => name(after, id))) }));
  if (changes.removed.length) lines.push(words.removed({ names: joinList(lang, changes.removed.map(id => name(before, id))) }));
  if (changes.modelFields) lines.push(words.modelFields);
  return lines.join(words.separator);
}
