import { defineText } from './define';

/**
 * Text of the demo bracelet (body-fit Task 4, decision 14 amended) and of the demo selector next to the
 * demo button, in both languages. `shared/demo-bracelet.ts` builds the model from the zh-TW side (or from
 * the English side when the page language is English); the part names and the model name are user-facing
 * data of the object. Function leaves take one flat object, as the table test needs.
 */
export const DEMO_TEXT = defineText({
  'zh-TW': {
    bracelet: {
      name: '智慧手環',
      summary: '本機示範資料：可戴在手腕上的智慧手環，含管狀環帶、錶身、電池與電路概念件、扣環。',
      assumption1: '這是預先建立的示範資料，並非 AI 生成。',
      assumption2: '環帶內圍 62 × 48 mm（周長約 173 mm）、寬 18 mm、壁厚約 3 mm；尺寸為示範用暫定值。',
      assumption3: '電池與電路位置為概念示意，未經工程驗證。',
      band: '環帶',
      case: '錶身',
      battery: '電池',
      board: '內部電路概念件',
      clasp: '扣環',
    },
    picker: {
      label: '示範物件',
      concept: '雙鏡頭概念裝置',
      bracelet: '智慧手環',
    },
  },
  en: {
    bracelet: {
      name: 'Smart bracelet',
      summary: 'Local demo data: a smart bracelet that can be worn on the wrist, with a tube band, a case, battery and circuit concept parts, and a clasp.',
      assumption1: 'This is prepared demo data, not AI generated.',
      assumption2: 'The band is 62 × 48 mm inside (about 173 mm around), 18 mm wide, with a wall of about 3 mm. The sizes are provisional demo values.',
      assumption3: 'The battery and circuit positions are conceptual and not engineering-verified.',
      band: 'Band',
      case: 'Case',
      battery: 'Battery',
      board: 'Circuit concept part',
      clasp: 'Clasp',
    },
    picker: {
      label: 'Demo object',
      concept: 'Dual-lens concept device',
      bracelet: 'Smart bracelet',
    },
  },
});
