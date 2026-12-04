import { z } from 'zod';
import type { StateChange } from '../../shared/agent';
import { joinMessage, planJoin } from '../../shared/contact';
import { quote } from '../../shared/i18n/format';
import { FaceIdSchema } from '../../shared/joint';
import { newJoint } from '../../shared/joint-rules';
import { PartIdSchema } from '../../shared/model';
import { splitForJoin } from '../../shared/pull-out';
import { addJoint, findObject, ObjectIdSchema, setTransform, WorkspaceError } from '../../shared/workspace';
import { PULL_OUT_TEXT } from '../i18n/pull-out';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { errorText } from '../provider';
import { checkedChange, fail, isToolResult, langOf, ok, resolveTarget } from './helpers';
import { jointDetail, methodText, printerOf, sideText } from './joint-helpers';
import { defineTool } from './registry';

// ---------------------------------------------------------------------------
// create_joint
// ---------------------------------------------------------------------------

const SideArgSchema = z.strictObject({
  objectId: ObjectIdSchema,
  partId: PartIdSchema.nullable().optional(),
  face: FaceIdSchema.nullable().optional(),
});

export const createJoint = defineTool({
  name: 'create_joint',
  label: toolLabel('createJoint'),
  category: 'assembly',
  description: 'joins two objects on flat faces. Two parts of one object are first separated: one of them becomes its own object, in place, and the two objects are then joined (the user can undo it as one step). Each side is { objectId, partId?, face? } with face one of +x, -x, +y, -y, +z, -z (part-local axes); leave partId and face out (or null) to let the tool pick the best facing pair of faces between the two sides. When the faces do not touch yet, the object of side b is moved with its assembly onto side a (faces whose normals differ by more than 15 degrees cannot be aligned: rotate an object first). Parts that are already in one assembly must already touch. The new joint gets the top recommended fixing method, is not confirmed, and its load and disassembly needs are unknown. Returns the joint id, the recommendation with reasons and the findings. Does not change the active object. Errors: UNKNOWN_OBJECT, UNKNOWN_PART, NO_CONTACT_FACE, CANNOT_ALIGN, NOT_TOUCHING, JOINT_LIMIT, OBJECT_LIMIT.',
  args: z.strictObject({ a: SideArgSchema, b: SideArgSchema }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ a, b }, { state, newObjectId, now }) {
    const ws = state.workspace;
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].joint;
    for (const side of [a, b]) {
      const object = resolveTarget(state, 'create_joint', side.objectId);
      if (isToolResult(object)) return object;
      if (side.partId != null && !object.model.parts.some(part => part.id === side.partId)) {
        return fail('create_joint', 'UNKNOWN_PART', text.unknownPart({ object: quote(lang, object.model.name), part: quote(lang, side.partId) }));
      }
    }
    const given = (side: typeof a) => ({ objectId: side.objectId, partId: side.partId ?? undefined, face: side.face ?? undefined });
    try {
      const plan = planJoin(ws, given(a), given(b));
      if (!plan.ok) return fail('create_joint', plan.code, joinMessage(plan.code, lang));
      // Two parts of one object: one of them is pulled out in place first, so the joint connects two objects.
      const split = plan.a.objectId === plan.b.objectId
        ? splitForJoin(ws, plan.a, plan.b, { newObjectId: newObjectId(), createdAt: now() })
        : null;
      // The joint is planned on the workspace after the move, as the mouse join does.
      const base = split ? split.ws : ws;
      const moved = plan.move ? setTransform(base, plan.move.objectId, plan.move.transform) : base;
      const joint = newJoint(moved, { id: newObjectId(), createdAt: now(), a: split ? split.a : plan.a, b: split ? split.b : plan.b }, printerOf(state));
      const objectChange = split ? split.change
        : plan.move ? { op: 'transform' as const, objectId: plan.move.objectId, transform: plan.move.transform } : null;
      const change: StateChange = {
        activeObjectId: null,
        object: objectChange,
        joint: { op: 'add', joint },
        selection: null, explode: null, tryOn: null,
      };
      const rejected = checkedChange(state, 'create_joint', change);
      if (rejected) return rejected;
      const after = addJoint(moved, joint);
      const movedText = plan.move ? TOOL_TEXT[lang].jointTool.movedTo({ name: quote(lang, ws.objects.find(object => object.id === plan.move!.objectId)?.model.name ?? '') }) : '';
      const pulledName = split ? findObject(split.ws, split.change.newObjectId)?.model.name : undefined;
      const pulledText = pulledName === undefined ? '' : PULL_OUT_TEXT[lang].joinPulled({ part: pulledName });
      const summary = TOOL_TEXT[lang].jointTool.created({
        a: sideText(after, joint.a, lang),
        b: sideText(after, joint.b, lang),
        method: methodText(joint.method, lang),
        moved: movedText,
        pulled: pulledText,
      });
      return ok('create_joint', summary, jointDetail(after, joint, printerOf(state), lang), change);
    } catch (error) {
      if (error instanceof WorkspaceError) return fail('create_joint', error.code, errorText(error, lang));
      throw error;
    }
  },
});
