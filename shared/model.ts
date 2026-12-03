import { z } from 'zod';
import { MODEL_TEXT } from './i18n/model';
import type { Lang } from './i18n/lang';

const text = z.string().trim().min(1).max(500);
const vector = (scalar: z.ZodNumber) => z.strictObject({ x: scalar, y: scalar, z: scalar });

export const PartSchema = z.strictObject({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  name: text,
  parentId: z.string().max(64).nullable(),
  primitive: z.enum(['box', 'sphere', 'cylinder', 'cone', 'torus', 'tube', 'shell']),
  dimensions: vector(z.number().min(0.001).max(100)),
  position: vector(z.number().min(-100).max(100)),
  rotation: vector(z.number().min(-360).max(360)),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  role: z.enum(['exterior', 'interior']),
  tubeRatio: z.number().min(0.05).max(0.95),
});

/** Part id format, for schemas that refer to parts without repeating the regex. */
export const PartIdSchema = PartSchema.shape.id;

// Keep the API JSON schema free of refinements. Apply semantic checks below
// after structured output parsing, and again before constructing any geometry.
export const ModelSpecSchema = z.strictObject({
  schemaVersion: z.literal('1.0'),
  name: text,
  summary: z.string().trim().min(1).max(2000),
  units: z.literal('m'),
  assumptions: z.array(text).max(20),
  parts: z.array(PartSchema).min(1).max(64),
});

export const GeneratedDesignSchema = z.strictObject({
  status: z.enum(['ready', 'approximation', 'unsupported']),
  explanation: z.string().trim().min(1).max(2000),
  model: ModelSpecSchema.nullable(),
});

export type Part = z.infer<typeof PartSchema>;
export type ModelSpec = z.infer<typeof ModelSpecSchema>;
export type GeneratedDesign = z.infer<typeof GeneratedDesignSchema>;

export interface GenerationResult {
  design: GeneratedDesign;
  source: 'codex' | 'claude' | 'openai';
  model: string;
  elapsedMs: number;
  requestId: string;
}

export const GenerationResultSchema = z.strictObject({
  design: GeneratedDesignSchema,
  source: z.enum(['codex', 'claude', 'openai']),
  model: z.string().min(1).max(100),
  elapsedMs: z.number().nonnegative(),
  requestId: z.string().min(1).max(100),
});

export type ModelErrorCode =
  | 'DUPLICATE_PART_ID' | 'CYCLIC_HIERARCHY' | 'UNKNOWN_PARENT' | 'HIERARCHY_TOO_DEEP' | 'UNSUPPORTED_WITH_MODEL' | 'MODEL_REQUIRED';

/** The ids a model error names. Only some codes use `id`. */
export interface ModelErrorParams { id?: string }

/** The text of a model error in one language (english-ui R13, R55). */
export function modelErrorText(error: { code: ModelErrorCode; params: ModelErrorParams }, lang: Lang): string {
  const words = MODEL_TEXT[lang].model;
  const id = error.params.id ?? '';
  switch (error.code) {
    case 'DUPLICATE_PART_ID': return words.duplicatePartId({ id });
    case 'CYCLIC_HIERARCHY': return words.cyclicHierarchy;
    case 'UNKNOWN_PARENT': return words.unknownParent({ id });
    case 'HIERARCHY_TOO_DEEP': return words.hierarchyTooDeep;
    case 'UNSUPPORTED_WITH_MODEL': return words.unsupportedWithModel;
    case 'MODEL_REQUIRED': return words.modelRequired;
  }
}

/** A model that breaks the model rules. `message` is the Traditional Chinese text; `code` is the machine value. */
export class ModelError extends Error {
  constructor(readonly code: ModelErrorCode, readonly params: ModelErrorParams = {}) {
    super(modelErrorText({ code, params }, 'zh-TW'));
    this.name = 'ModelError';
  }
}

export function validateModel(input: unknown): ModelSpec {
  const model = ModelSpecSchema.parse(input);
  const byId = new Map<string, Part>();
  for (const part of model.parts) {
    if (byId.has(part.id)) throw new ModelError('DUPLICATE_PART_ID', { id: part.id });
    byId.set(part.id, part);
  }
  for (const part of model.parts) {
    const visited = new Set<string>([part.id]);
    let parentId = part.parentId;
    let depth = 0;
    while (parentId !== null) {
      if (visited.has(parentId)) throw new ModelError('CYCLIC_HIERARCHY');
      const parent = byId.get(parentId);
      if (!parent) throw new ModelError('UNKNOWN_PARENT', { id: parentId });
      visited.add(parentId);
      if (++depth > 12) throw new ModelError('HIERARCHY_TOO_DEEP');
      parentId = parent.parentId;
    }
  }
  return model;
}

export function validateDesign(input: unknown): GeneratedDesign {
  const design = GeneratedDesignSchema.parse(input);
  if (design.status === 'unsupported') {
    if (design.model !== null) throw new ModelError('UNSUPPORTED_WITH_MODEL');
  } else {
    if (design.model === null) throw new ModelError('MODEL_REQUIRED');
    design.model = validateModel(design.model);
  }
  return design;
}

export function validateGenerationResult(input: unknown): GenerationResult {
  const result = GenerationResultSchema.parse(input);
  result.design = validateDesign(result.design);
  return result;
}
