import { z } from 'zod';
import type { ObjectToolDetail, StateChange } from '../../shared/agent';
import { quote } from '../../shared/i18n/format';
import { ObjectIdSchema } from '../../shared/workspace';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { checkedChange, isToolResult, langOf, ok, resolveTarget, switchTo } from './helpers';
import { defineTool } from './registry';

export const setActiveObject = defineTool({
  name: 'set_active_object',
  label: toolLabel('setActiveObject'),
  category: 'design',
  description: 'makes an object (objectId) the active one, which the other tools act on by default. Already active is fine. Returns UNKNOWN_OBJECT for an unknown objectId and NO_MODEL if the workspace is empty.',
  args: z.strictObject({ objectId: ObjectIdSchema }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ objectId }, { state }) {
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].activeObject;
    const target = resolveTarget(state, 'set_active_object', objectId);
    if (isToolResult(target)) return target;
    const detail: ObjectToolDetail = { objectId: target.id, activeObjectId: target.id, transform: null };
    const activeObjectId = switchTo(state, target);
    const name = quote(lang, target.model.name);
    if (activeObjectId === null) {
      return ok('set_active_object', text.already({ name }), detail, null);
    }
    const change: StateChange = { activeObjectId, object: null, selection: null, explode: null, tryOn: null };
    const rejected = checkedChange(state, 'set_active_object', change);
    if (rejected) return rejected;
    return ok('set_active_object', text.switched({ name }), detail, change);
  },
});
