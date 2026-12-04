import { z } from 'zod';
import type { AttachToBodyDetail, StateChange, ToolResult } from '../../shared/agent';
import { localized } from '../../shared/i18n/define';
import { BODY_FIT_TEXT } from '../i18n/body-fit';
import { isToolResult, langOf, ok, OptionalObjectIdSchema, resolveTarget } from './helpers';
import { defineTool } from './registry';

/**
 * Shows the user's own object on the user's wrist (`anchor` `wrist`), or takes it off (`off`). Body-fit R63 and R64:
 * it sets `tryOn` and the session field `bodyFit`, and changes no workspace data. It never starts the camera.
 */
export const attachToBody = defineTool({
  name: 'attach_to_body',
  // The registry wants one label; the table holds both languages and the label is shown in Traditional Chinese.
  label: localized(BODY_FIT_TEXT['zh-TW'].attach.label, BODY_FIT_TEXT.en.attach.label),
  category: 'body',
  description: "shows the user's own object (objectId, default: the active object) on the user's wrist (anchor 'wrist'), or takes it off (anchor 'off'). It needs the camera on for the wrist and never starts the camera. The fit is measured by the user in the fit panel, not by you. Returns NO_MODEL, UNKNOWN_OBJECT.",
  args: z.strictObject({ objectId: OptionalObjectIdSchema, anchor: z.enum(['wrist', 'off']) }),
  side: 'server',
  scope: 'project',
  effects: 'uses-camera',
  async run({ objectId, anchor }, { state }) {
    const target = resolveTarget(state, 'attach_to_body', objectId);
    if (isToolResult(target)) return target;
    const text = BODY_FIT_TEXT[langOf(state)].attach;
    if (anchor === 'wrist' && !state.cameraOn) {
      const detail: AttachToBodyDetail = { anchor, objectId: null, cameraOn: false, message: text.needCamera };
      return { tool: 'attach_to_body', ok: false, summary: text.needCamera, detail, stateChange: null } satisfies ToolResult;
    }
    const worn = anchor === 'wrist' ? target.id : null;
    const message = anchor === 'wrist' ? text.on : text.off;
    const detail: AttachToBodyDetail = { anchor, objectId: worn, cameraOn: state.cameraOn, message };
    const change: StateChange = {
      activeObjectId: null,
      object: null,
      selection: null,
      explode: null,
      tryOn: anchor === 'wrist',
      bodyFit: { anchor, objectId: worn },
    };
    return ok('attach_to_body', message, detail, change);
  },
});
