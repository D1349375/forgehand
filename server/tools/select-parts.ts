import { z } from 'zod';
import { PartIdSchema, type SelectPartsDetail, type StateChange } from '../../shared/agent';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { checkedChange, fail, isToolResult, langOf, ok, OptionalObjectIdSchema, resolveTarget, switchTo } from './helpers';
import { defineTool } from './registry';

export const selectParts = defineTool({
  name: 'select_parts',
  label: toolLabel('selectParts'),
  category: 'design',
  description: 'sets the part selection on an object (objectId, default: the active object) and makes it active. Returns UNKNOWN_OBJECT for an unknown objectId and NO_MODEL if the workspace is empty.',
  args: z.strictObject({ partIds: z.array(PartIdSchema).max(64), objectId: OptionalObjectIdSchema }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ partIds, objectId }, { state }) {
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].select;
    const target = resolveTarget(state, 'select_parts', objectId);
    if (isToolResult(target)) return target;
    const ids = new Set(target.model.parts.map(part => part.id));
    for (const id of partIds) {
      if (!ids.has(id)) return fail('select_parts', 'INVALID_ARGS', text.invalidPart({ id }));
    }
    const selection = [...new Set(partIds)];
    const change: StateChange = {
      activeObjectId: switchTo(state, target), object: null,
      selection: { objectId: target.id, partIds: selection }, explode: null, tryOn: null,
    };
    const rejected = checkedChange(state, 'select_parts', change);
    if (rejected) return rejected;
    const detail: SelectPartsDetail = { objectId: target.id, selection };
    return ok('select_parts', selection.length ? text.selected({ count: selection.length }) : text.cleared, detail, change);
  },
});
