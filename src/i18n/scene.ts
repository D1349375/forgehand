import { defineText } from '../../shared/i18n/define';
import type { Lang } from '../../shared/i18n/lang';
/**
 * The texts of the 3D view (english-ui Task 4, design 6.4). `SceneViewport` gets `SceneLabels` from `App`, so the viewport
 * needs no context. Render failures are sent as a `SceneFailure` and turned into text by `App` in the current language.
 */
export const SCENE_TEXT = defineText({
  'zh-TW': {
    canvas: '3D 概念模型，可拖曳旋轉、滾輪縮放，點擊零件即可選取',
    joinCue: '可以接合',
    failure: {
      noWebgl: '此瀏覽器無法啟用 3D 顯示。請使用支援 WebGL 2 的最新版瀏覽器並開啟硬體加速。',
      lost: '3D 顯示暫時中斷。請重新整理頁面以恢復；可先保留目前的文字描述。',
      build: (p: { kept: boolean }) => `無法建立這份 3D 模型，請調整描述後重試。${p.kept ? '上一個成功模型仍保留。' : '目前沒有可展示的模型。'}`,
    },
  },
  en: {
    canvas: '3D concept model. Drag to rotate, scroll to zoom, and click a part to select it',
    joinCue: 'Ready to join',
    failure: {
      noWebgl: 'This browser cannot show the 3D view. Use the latest browser that supports WebGL 2, and turn on hardware acceleration.',
      lost: 'The 3D view stopped for a moment. Reload the page to get it back. The text description is still there.',
      build: p => `This 3D model could not be built. Adjust the description and try again. ${p.kept ? 'The last successful model is still kept.' : 'There is no model to show.'}`,
    },
  },
});

/** The labels `SceneViewport` draws and sets on the canvas. */
export interface SceneLabels {
  readonly canvas: string;
  readonly joinCue: string;
}

export const sceneLabels = (lang: Lang): SceneLabels => ({ canvas: SCENE_TEXT[lang].canvas, joinCue: SCENE_TEXT[lang].joinCue });

/** A render failure the viewport reports. `build` says whether the last successful model is still on screen. */
export type SceneFailure = { kind: 'no-webgl' } | { kind: 'lost' } | { kind: 'build'; kept: boolean };

export function sceneFailureText(failure: SceneFailure, lang: Lang): string {
  if (failure.kind === 'no-webgl') return SCENE_TEXT[lang].failure.noWebgl;
  if (failure.kind === 'lost') return SCENE_TEXT[lang].failure.lost;
  return SCENE_TEXT[lang].failure.build({ kept: failure.kept });
}
