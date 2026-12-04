import { z } from 'zod';
import type { ObjectToolDetail, StateChange } from '../../shared/agent';
import { assemblyOf } from '../../shared/assembly';
import { quote } from '../../shared/i18n/format';
import { ObjectIdSchema, ObjectTransformSchema, type ObjectTransform } from '../../shared/workspace';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { checkedChange, fail, isToolResult, langOf, ok, resolveTarget, switchTo } from './helpers';
import { defineTool } from './registry';

export const setTransform = defineTool({
  name: 'set_transform',
  label: toolLabel('setTransform'),
  category: 'design',
  description: 'moves and/or rotates a whole object (objectId) and makes it active. position is in metres and rotation in degrees (XYZ Euler), each a full { x, y, z }; give at least one. A value left out keeps its current value. It moves the whole assembly of jointed objects: every object joined to it moves with it as one rigid body, and the result lists how many. It never changes the size of the object; use edit_design for that. Returns UNKNOWN_OBJECT for an unknown objectId and NO_MODEL if the workspace is empty.',
  args: z.strictObject({
    objectId: ObjectIdSchema,
    position: ObjectTransformSchema.shape.position.nullable().optional(),
    rotation: ObjectTransformSchema.shape.rotation.nullable().optional(),
  }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ objectId, position, rotation }, { state }) {
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].transform;
    const target = resolveTarget(state, 'set_transform', objectId);
    if (isToolResult(target)) return target;
    if (!position && !rotation) return fail('set_transform', 'INVALID_ARGS', text.needValue);
    const transform: ObjectTransform = {
      position: position ?? target.transform.position,
      rotation: rotation ?? target.transform.rotation,
    };
    const change: StateChange = {
      activeObjectId: switchTo(state, target),
      object: { op: 'transform', objectId: target.id, transform },
      selection: null, explode: null, tryOn: null,
    };
    const rejected = checkedChange(state, 'set_transform', change);
    if (rejected) return rejected;
    const detail: ObjectToolDetail = {
      objectId: target.id, activeObjectId: change.activeObjectId ?? state.workspace.activeObjectId, transform,
    };
    const others = assemblyOf(state.workspace, target.id).length - 1;
    const name = quote(lang, target.model.name);
    const summary = others > 0 ? text.movedWithJoints({ name, others }) : text.moved({ name });
    return ok('set_transform', summary, detail, change);
  },
});
