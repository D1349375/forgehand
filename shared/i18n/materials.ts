import { defineText } from './define';

/**
 * Material names in both languages (english-ui R13, glossary §11). Abbreviations such as PLA are names and
 * stay the same. The Chinese side is the value the `label` field of `shared/materials.ts` keeps for existing callers.
 */
export const MATERIAL_TEXT = defineText({
  'zh-TW': {
    pla: 'PLA',
    petg: 'PETG',
    abs: 'ABS',
    tpu: 'TPU',
    nylon: '尼龍',
    resin: '樹脂',
    aluminium: '鋁',
    steel: '鋼',
  },
  en: {
    pla: 'PLA',
    petg: 'PETG',
    abs: 'ABS',
    tpu: 'TPU',
    nylon: 'Nylon',
    resin: 'Resin',
    aluminium: 'Aluminium',
    steel: 'Steel',
  },
});
