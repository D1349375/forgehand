import { defineText } from '../../shared/i18n/define';
import type { Lang } from '../../shared/i18n/lang';
/**
 * The texts of the 物件 panel and its rules (english-ui Task 4, design 6.4): the object-name validation messages of
 * `object-panel.ts` (`renameObject` throws an `ObjectNameError` with a code, and the panel renders it here), the panel's
 * own labels, and the notices `app-rules.ts` gives when an AI edit may no longer be applied.
 */
export const OBJECT_TEXT = defineText({
  'zh-TW': {
    name: {
      empty: '物件名稱不能是空的。',
      tooLong: (p: { max: number }) => `物件名稱最多 ${p.max} 個字。`,
    },
    region: '物件',
    heading: '物件',
    listLabel: '物件清單',
    parts: (p: { n: number }) => `${p.n} 件`,
    nameLabel: '名稱',
    nameField: '物件名稱',
    materialLabel: '材料',
    materialField: '材料',
    vector: { position: '物件位置', rotation: '物件角度' },
    remove: '刪除物件',
  },
  en: {
    name: {
      empty: 'An object name cannot be empty.',
      tooLong: p => `An object name can be at most ${p.max} characters.`,
    },
    region: 'Objects',
    heading: 'Objects',
    listLabel: 'Object list',
    parts: p => `${p.n} ${p.n === 1 ? 'part' : 'parts'}`,
    nameLabel: 'Name',
    nameField: 'Object name',
    materialLabel: 'Material',
    materialField: 'Material',
    vector: { position: 'Object position', rotation: 'Object angle' },
    remove: 'Delete object',
  },
});

/** Why a new object name was refused (`renameObject`). */
export type ObjectNameCode = 'EMPTY' | 'TOO_LONG';

export const objectNameText = (code: ObjectNameCode, max: number, lang: Lang): string =>
  code === 'EMPTY' ? OBJECT_TEXT[lang].name.empty : OBJECT_TEXT[lang].name.tooLong({ max });

/** The notice for an AI edit that may no longer be applied (`canApplyEdit`). */
export const EDIT_MOMENT_TEXT = defineText({
  'zh-TW': {
    answer: '等待期間已換成另一個模型，這次修改沒有套用。',
    conflict: '目前顯示的已是另一個物件，這次 AI 修改沒有套用。',
  },
  en: {
    answer: 'The model was swapped for another one while you waited, so this edit was not applied.',
    conflict: 'The object on screen is now a different one, so this AI edit was not applied.',
  },
});
