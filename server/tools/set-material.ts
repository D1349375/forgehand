import { z } from 'zod';
import type { ObjectToolDetail, StateChange } from '../../shared/agent';
import { quote } from '../../shared/i18n/format';
import { materialLabel, MaterialIdSchema } from '../../shared/materials';
import { ObjectIdSchema } from '../../shared/workspace';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { checkedChange, isToolResult, langOf, ok, resolveTarget, switchTo } from './helpers';
import { defineTool } from './registry';

export const setMaterial = defineTool({
  name: 'set_material',
  label: toolLabel('setMaterial'),
  category: 'assembly',
  description: 'sets the material of a whole object (objectId) and makes it active. material is one of pla, petg, abs, tpu, nylon, resin, aluminium, steel, or null for not specified. The material decides which fixing methods suit the object (for example heat-set inserts need a printable, non-flexible plastic). It does not change geometry or tolerances. Returns UNKNOWN_OBJECT for an unknown objectId.',
  args: z.strictObject({ objectId: ObjectIdSchema, material: MaterialIdSchema.nullable() }),
  side: 'server',
  scope: 'project',
  effects: 'writes-scene',
  async run({ objectId, material }, { state }) {
    const target = resolveTarget(state, 'set_material', objectId);
    if (isToolResult(target)) return target;
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].material;
    const name = quote(lang, target.model.name);
    const detail: ObjectToolDetail = { objectId: target.id, activeObjectId: state.workspace.activeObjectId, transform: null };
    const materialName = material === null ? TOOL_TEXT[lang].joint.unknownNeed : quote(lang, materialLabel(material, lang));
    if ((target.material ?? null) === material) return ok('set_material', text.already({ name, material: materialName }), detail, null);
    const change: StateChange = {
      activeObjectId: switchTo(state, target),
      object: { op: 'material', objectId: target.id, material },
      selection: null, explode: null, tryOn: null,
    };
    const rejected = checkedChange(state, 'set_material', change);
    if (rejected) return rejected;
    const summary = material === null ? text.cleared({ name }) : text.set({ name, material: materialName });
    return ok('set_material', summary, { ...detail, activeObjectId: change.activeObjectId ?? state.workspace.activeObjectId }, change);
  },
});
