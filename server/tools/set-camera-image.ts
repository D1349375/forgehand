import { z } from 'zod';
import type { SetCameraImageDetail } from '../../shared/agent';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { langOf, ok } from './helpers';
import { defineTool } from './registry';

export const setCameraImage = defineTool({
  name: 'set_camera_image',
  label: toolLabel('setCameraImage'),
  category: 'view',
  description: 'shows or hides the live camera image behind the model; hand tracking and try-on keep running. Asks the user to turn the camera on if it is off.',
  args: z.strictObject({ visible: z.boolean() }),
  side: 'server',
  scope: 'project',
  effects: 'uses-camera',
  async run({ visible }, { state }) {
    // The tool never starts the camera; it does not need a model either.
    const text = TOOL_TEXT[langOf(state)].camera;
    if (!state.cameraOn) {
      const detail: SetCameraImageDetail = { visible, cameraOn: false, message: text.off };
      return { tool: 'set_camera_image', ok: false, summary: text.off, detail, stateChange: null };
    }
    const message = visible ? text.shown : text.hidden;
    const detail: SetCameraImageDetail = { visible, cameraOn: true, message };
    return ok('set_camera_image', message, detail, {
      activeObjectId: null, object: null, selection: null, explode: null, tryOn: null, cameraHidden: !visible,
    });
  },
});
