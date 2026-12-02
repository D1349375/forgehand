import { defineText } from '../../shared/i18n/define';

/**
 * Text of the body-fit agent tools (`attach_to_body`, `fit_to_body`) and of the measurement line of the
 * agent's state while body fit is on (body-fit R63 to R68). The tools pick the language with `langOf(state)`.
 * Numbers come from the fit summary, never from the model. Sides, classes and ranges come from `FIT_UI`
 * in `shared/i18n/fit.ts`, so they read the same as in the panel.
 */
export const BODY_FIT_TEXT = defineText({
  'zh-TW': {
    attach: {
      /** The tool label the user sees in the agent log. */
      label: '試戴',
      on: '已開啟試戴，物件會顯示在你的手腕上。',
      off: '已關閉試戴。',
      needCamera: '請先開啟攝影機再試戴。',
    },
    fit: {
      /** The tool label the user sees in the agent log. */
      label: '調整尺寸',
      noMeasurement: '還沒有手腕尺寸。請先在試戴面板量測手腕或輸入捲尺數值。',
      noRing: '找不到可以環繞手腕的零件。請先指定環形零件，或讓物件有一個環。',
      outOfRange: '調整後的尺寸超出零件的限制。請換一個環形零件、縮小餘量，或請 AI 調整。',
      jointNotFollowed: '接合的物件沒有跟著移動，請檢查接合位置。',
      /** The result line: `changed` when the ring was resized, `unchanged` when it already had the size. */
      changed: (p: { numbers: string; verdict: string }) => `已調整：${p.numbers}。${p.verdict}`,
      unchanged: (p: { numbers: string; verdict: string }) => `沒有需要修改：${p.numbers}。${p.verdict}`,
      /** `內圍 171 mm，手腕 165 mm（捲尺），餘量 6 mm（貼合）` */
      numbersFit: (p: { inner: string; wrist: string; spare: string; clearance: string }) =>
        `內圍 ${p.inner} mm，手腕 ${p.wrist}，餘量 ${p.spare} mm（${p.clearance}）`,
      numbersOpen: (p: { opening: string; wrist: string }) => `${p.opening}，手腕 ${p.wrist}`,
      allFit: '全部角度合適。',
      stillUnfit: (p: { problems: string }) => `還有地方不合適（${p.problems}）。可以再試一次。`,
      /** The measurement line of the agent's state: `量測：手腕 165 mm（捲尺），貼合度：餘量 15 mm，壓迫：拇指側 60°–110°` */
      stateLine: (p: { wrist: string; fit: string }) => `量測：手腕 ${p.wrist}，貼合度：${p.fit}`,
      spare: (p: { mm: string }) => `餘量 ${p.mm} mm`,
      /** Joins the parts of a line: the spare and the angle ranges. */
      joiner: '，',
      clearance: { snug: '貼合', comfort: '舒適', loose: '寬鬆', custom: '自訂' },
    },
  },
  en: {
    attach: {
      label: 'Try on',
      on: 'Body fit is on: the object is shown on your wrist.',
      off: 'Body fit is off.',
      needCamera: 'Turn on the camera before trying it on.',
    },
    fit: {
      label: 'Fit to body',
      noMeasurement: 'There is no wrist size yet. Measure the wrist in the fit panel, or type a tape measure value first.',
      noRing: 'No part was found that wraps the wrist. Name a ring part, or give the object a ring.',
      outOfRange: 'The new size is outside the limits of the part. Try another ring part, a smaller clearance, or ask the AI to adjust it.',
      jointNotFollowed: 'The joined object did not move with it. Check the joint position.',
      changed: p => `Fitted: ${p.numbers}. ${p.verdict}`,
      unchanged: p => `Nothing to change: ${p.numbers}. ${p.verdict}`,
      numbersFit: p => `inside ${p.inner} mm, wrist ${p.wrist}, spare ${p.spare} mm (${p.clearance})`,
      numbersOpen: p => `${p.opening}, wrist ${p.wrist}`,
      allFit: 'Every angle fits.',
      stillUnfit: p => `Some angles still do not fit (${p.problems}). You can try again.`,
      stateLine: p => `Measured: wrist ${p.wrist}, fit: ${p.fit}`,
      spare: p => `spare ${p.mm} mm`,
      joiner: ', ',
      clearance: { snug: 'snug', comfort: 'comfortable', loose: 'loose', custom: 'custom' },
    },
  },
});
