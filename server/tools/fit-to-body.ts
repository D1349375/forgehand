import { z } from 'zod';
import type { FitToBodyDetail, StateChange, ToolResult } from '../../shared/agent';
import type { BodySnapshot, Closure, FitSummary, Placement, RingChoice, WristMeasurement } from '../../shared/body';
import { realignJoint } from '../../shared/contact';
import { applyEditPlan, EditError, validateEditPlan, type EditPlan } from '../../shared/edit';
import { armProfileOf, effectiveClearance, evaluateFit } from '../../shared/fit';
import { CLEARANCE_CUSTOM_MAX_MM, CLEARANCE_CUSTOM_MIN_MM, CLEARANCE_PRESETS_MM } from '../../shared/fit-constants';
import { formatMm } from '../../shared/fit-text';
import { ringFrame } from '../../shared/fit-geometry';
import { clearArm, FitResizeError, innerSemiAxesMm, resizeRing } from '../../shared/fit-resize';
import { className, FIT_UI, measuredText, rangeLines, sideName, stateText } from '../../shared/i18n/fit';
import type { Lang } from '../../shared/i18n/lang';
import { PartIdSchema, type ModelSpec } from '../../shared/model';
import { applyWorkspaceChange, type Workspace } from '../../shared/workspace';
import type { AgentWorkingState } from '../agent-tools';
import { BODY_FIT_TEXT } from '../i18n/body-fit';
import { localized } from '../../shared/i18n/define';
import { editTask } from '../provider';
import {
  checkedChange, detailOf, fail, isToolResult, langOf, ok, OptionalObjectIdSchema, requireRun, resolveTarget, switchTo,
} from './helpers';
import { defineTool } from './registry';

type ClearancePreset = 'snug' | 'comfort' | 'loose' | 'custom';

/** The sign of the body angles for the worn side (design 6.2): +1 for the right arm, -1 for the left. */
const signOf = (wrist: WristMeasurement): 1 | -1 => (wrist.side === 'right' ? 1 : -1);

/** The effective clearance of the fit maths (design 6.2): a closed ring without a clasp must pass over the hand. */
function effectiveOf(wrist: WristMeasurement, closure: Closure, clearanceMm: number): number {
  return effectiveClearance({
    clearanceMm, opens: closure !== 'closed', passageWidthMm: wrist.passage?.mm ?? null, wristCircumferenceMm: wrist.circumference.mm,
  });
}

/** The fit of `model` on the measured wrist, with `ringPartId` as the ring. Always recomputed here (body-fit R68). */
function fitOf(model: ModelSpec, ringPartId: string, wrist: WristMeasurement, body: BodySnapshot, clearanceMm: number): FitSummary {
  return evaluateFit({
    parts: model, choice: { kind: 'part', partId: ringPartId }, wrist, placement: body.placement, closure: body.closure, clearanceMm, sign: signOf(wrist),
  }).analysis.summary;
}

/** The axis (x, y or z) of the model that a ring direction is nearest to. */
function axisName(v: { x: number; y: number; z: number }): 'x' | 'y' | 'z' {
  const magnitudes = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
  return (['x', 'y', 'z'] as const)[magnitudes.indexOf(Math.max(...magnitudes))]!;
}

/**
 * The result line of a fit: the numbers of R54 with the clearance name, then the verdict. When an angle is
 * still tight or loose, the verdict names the sides and offers another try (R68). Never called with the model's text.
 */
function resultLine(lang: Lang, summary: FitSummary, preset: ClearancePreset, changed: boolean): string {
  const text = BODY_FIT_TEXT[lang].fit;
  const wrist = measuredText(lang, summary.wrist);
  let numbers: string;
  if (summary.innerMm === null && summary.openingDeg !== null && summary.openingAtDeg !== null) {
    const opening = FIT_UI[lang].numbers.opening({ deg: formatMm(summary.openingDeg), side: sideName(lang, summary.openingAtDeg) });
    numbers = text.numbersOpen({ opening, wrist });
  } else {
    numbers = text.numbersFit({
      inner: formatMm(summary.innerMm ?? 0), wrist, spare: formatMm(summary.spareMm ?? 0), clearance: text.clearance[preset],
    });
  }
  let verdict: string;
  if (summary.state === 'fits') verdict = text.allFit;
  else if (summary.state === 'cannot-pass') verdict = FIT_UI[lang].numbers.cannotPass;
  else {
    const problems = rangeLines(lang, summary).filter(line => !line.startsWith(className(lang, 'fits'))).join(text.joiner);
    verdict = text.stillUnfit({ problems });
  }
  return changed ? text.changed({ numbers, verdict }) : text.unchanged({ numbers, verdict });
}

/**
 * Whether every joint of the object can follow the change. `realignJoint` returns the workspace unchanged when
 * the joint already fits. A move of any object, the resized one included, needs a second object change in the
 * same result, and a result carries one (`ObjectChangeSchema` in shared/workspace.ts). Such a joint is not followed.
 */
function jointsFollow(ws: Workspace, objectId: string): boolean {
  return ws.joints
    .filter(joint => joint.a.objectId === objectId || joint.b.objectId === objectId)
    .every(joint => {
      try {
        return realignJoint(ws, joint.id) === ws;
      } catch {
        return false;
      }
    });
}

/**
 * `fit_to_body`: sets the ring of the object to the measured wrist plus the clearance (body-fit R66 to R68, design 6.6).
 * A tube or torus ring is resized locally, with no model call and one `object` change of op `model`. Any other ring
 * goes to the edit task with a generated instruction. The fit before and after comes from `evaluateFit`.
 */
export const fitToBody = defineTool({
  name: 'fit_to_body',
  // The registry wants one label; the table holds both languages and the label is shown in Traditional Chinese.
  label: localized(BODY_FIT_TEXT['zh-TW'].fit.label, BODY_FIT_TEXT.en.fit.label),
  category: 'body',
  description: 'sizes the ring of an object (objectId, default: the active object) to the wrist measured in the fit panel: inner perimeter = wrist + clearance (clearance: snug, comfort or loose; or clearanceMm; default the panel clearance). A tube or torus ring is resized directly; other shapes go to the edit model. Needs a wrist measurement (the user measures it; you cannot). Returns the fit before and after. Errors: NO_MODEL, UNKNOWN_OBJECT, NO_MEASUREMENT, NO_RING, FIT_OUT_OF_RANGE.',
  args: z.strictObject({
    objectId: OptionalObjectIdSchema,
    clearance: z.enum(['snug', 'comfort', 'loose']).nullable().optional(),
    clearanceMm: z.number().min(CLEARANCE_CUSTOM_MIN_MM).max(CLEARANCE_CUSTOM_MAX_MM).nullable().optional(),
    ringPartId: PartIdSchema.nullable().optional(),
  }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ objectId, clearance, clearanceMm, ringPartId }, { state, provider }, signal) {
    const target = resolveTarget(state, 'fit_to_body', objectId);
    if (isToolResult(target)) return target;
    const lang = langOf(state);
    const text = BODY_FIT_TEXT[lang].fit;
    const body = state.body;
    const wrist = body?.wrist;
    if (!body || !wrist) return fail('fit_to_body', 'NO_MEASUREMENT', text.noMeasurement);

    // The clearance: the number given, else the preset given, else the panel's clearance.
    const preset: ClearancePreset = clearanceMm !== null && clearanceMm !== undefined ? 'custom'
      : clearance ? clearance : body.clearance.preset;
    const mm = clearanceMm ?? (clearance ? CLEARANCE_PRESETS_MM[clearance] : body.clearance.mm);
    const effective = effectiveOf(wrist, body.closure, mm);

    // The ring: the argument, else the panel's choice, else the fit's own pick. A ring part is needed (R66).
    const choice: RingChoice | null = ringPartId ? { kind: 'part', partId: ringPartId } : body.ring;
    const setup = ringFrame(target.model, choice);
    const ringId = setup?.ringPartId ?? null;
    if (ringId === null || (ringPartId && ringId !== ringPartId)) return fail('fit_to_body', 'NO_RING', text.noRing);

    const before = fitOf(target.model, ringId, wrist, body, mm);
    const ring = target.model.parts.find(part => part.id === ringId)!;
    const placement: Placement = body.placement;

    if (ring.primitive === 'tube' || ring.primitive === 'torus') {
      let resized: ReturnType<typeof resizeRing>;
      try {
        resized = resizeRing({
          model: target.model, ringPartId: ringId, widthMm: wrist.width.mm, thicknessMm: wrist.thickness.mm,
          clearanceMm: effective, rollDeg: placement.rollDeg, arm: armProfileOf(wrist), placement,
        });
      } catch (error) {
        if (error instanceof FitResizeError && error.code === 'FIT_OUT_OF_RANGE') return fail('fit_to_body', 'FIT_OUT_OF_RANGE', text.outOfRange);
        if (error instanceof FitResizeError && (error.code === 'NO_RING' || error.code === 'NOT_RESIZABLE')) return fail('fit_to_body', 'NO_RING', text.noRing);
        throw error;
      }
      if (!resized.changed) {
        const summary = resultLine(lang, before, preset, false);
        const detail: FitToBodyDetail = { objectId: target.id, method: 'resize', before, after: before, changes: 0, message: summary };
        return ok('fit_to_body', summary, detail, null);
      }
      const partIds = resized.plan.operations.map(operation => operation.partId);
      const change: StateChange = {
        activeObjectId: switchTo(state, target),
        object: { op: 'model', objectId: target.id, model: resized.model, source: target.source, providerModel: target.providerModel },
        selection: { objectId: target.id, partIds },
        explode: null,
        tryOn: null,
      };
      const rejected = checkedChange(state, 'fit_to_body', change);
      if (rejected) return rejected;
      const joints = jointsFollow(applyWorkspaceChange(state.workspace, change).after, target.id);
      const after = fitOf(resized.model, ringId, wrist, body, mm);
      const summary = resultLine(lang, after, preset, true) + (joints ? '' : ` ${text.jointNotFollowed}`);
      const detail: FitToBodyDetail = { objectId: target.id, method: 'resize', before, after, changes: partIds.length, message: summary };
      return ok('fit_to_body', summary, detail, change);
    }

    // Any other ring: the edit task resizes the opening (decision 7, option A). The sizes come from the same maths.
    const arm = armProfileOf(wrist);
    const halfWidthMm = setup!.halfWidthMm;
    const inner = clearArm({
      ...innerSemiAxesMm({ arm, placement, halfWidthMm, widthMm: wrist.width.mm, thicknessMm: wrist.thickness.mm, clearanceMm: effective }),
      arm, placement, halfWidthMm,
    });
    const frame = setup!.frame;
    const instruction = `Resize the opening of the part(s) that wrap the wrist so the inner opening is ${formatMm(2 * inner.across)} mm wide along the model's ${axisName(frame.x)} axis and ${formatMm(2 * inner.face)} mm along its ${axisName(frame.z)} axis, measured inside; move attached parts with it; keep the look and every other dimension.`;
    const run = requireRun(provider);
    const planRaw = await run(editTask(target.model, instruction, [ringId], lang, { detail: detailOf(state) }), signal);
    let plan: EditPlan;
    try {
      plan = validateEditPlan(planRaw);
    } catch (error) {
      if (error instanceof EditError) return fail('fit_to_body', 'INVALID_EDIT', error.message);
      throw error;
    }
    if (plan.status !== 'applied') {
      const detail: FitToBodyDetail = { objectId: target.id, method: 'edit', before, after: null, changes: 0, message: plan.explanation };
      return { tool: 'fit_to_body', ok: false, summary: plan.explanation, detail, stateChange: null };
    }
    let applied: ReturnType<typeof applyEditPlan>;
    try {
      applied = applyEditPlan(target.model, plan);
    } catch (error) {
      if (error instanceof EditError) return fail('fit_to_body', 'INVALID_EDIT', error.message);
      throw error;
    }
    const { model, changes } = applied;
    const change: StateChange = {
      activeObjectId: switchTo(state, target),
      object: { op: 'model', objectId: target.id, model, source: provider.name, providerModel: provider.model },
      selection: { objectId: target.id, partIds: [...changes.added, ...changes.updated] },
      explode: null,
      tryOn: null,
    };
    const rejected = checkedChange(state, 'fit_to_body', change);
    if (rejected) return rejected;
    const after = fitOf(model, ringId, wrist, body, mm);
    const count = changes.added.length + changes.updated.length + changes.removed.length;
    const summary = resultLine(lang, after, preset, true);
    const detail: FitToBodyDetail = { objectId: target.id, method: 'edit', before, after, changes: count, message: summary };
    return ok('fit_to_body', summary, detail, change);
  },
});

/**
 * The measurement line of the agent's state while body fit is on (body-fit R65, R72): the wrist size with its source,
 * then the spare and the tight or loose angle ranges. Computed by `evaluateFit`. Null when no measurement is set,
 * or when the worn object is not in the workspace.
 */
export function measurementLine(state: AgentWorkingState): string | null {
  const body = state.body;
  const wrist = body?.wrist;
  if (!body || !wrist) return null;
  const object = state.workspace.objects.find(entry => entry.id === body.objectId);
  if (!object) return null;
  const lang = langOf(state);
  const text = BODY_FIT_TEXT[lang].fit;
  const summary = evaluateFit({
    parts: object.model, choice: body.ring, wrist, placement: body.placement, closure: body.closure, clearanceMm: body.clearance.mm, sign: signOf(wrist),
  }).analysis.summary;
  const parts = summary.innerMm === null
    ? [stateText(lang, summary.state)]
    : [text.spare({ mm: formatMm(summary.spareMm ?? 0) })];
  parts.push(...rangeLines(lang, summary).filter(line => !line.startsWith(className(lang, 'fits'))));
  return text.stateLine({ wrist: measuredText(lang, summary.wrist), fit: parts.join(text.joiner) });
}
