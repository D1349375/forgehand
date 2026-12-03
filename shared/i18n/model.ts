import { defineText } from './define';
import { quote } from './format';

/**
 * Texts of the model validation (`shared/model.ts`), of the edit plans (`shared/edit.ts`) and of the
 * change summary `describeChanges` (english-ui R13, R46, R55). Errors carry a code and ids or names; these
 * tables render them. Zod issues are never turned into text (R46).
 */
export const MODEL_TEXT = defineText({
  'zh-TW': {
    model: {
      duplicatePartId: (p: { id: string }) => `重複零件 ID：${p.id}`,
      cyclicHierarchy: '零件階層不可循環',
      unknownParent: (p: { id: string }) => `找不到父零件：${p.id}`,
      hierarchyTooDeep: '零件階層不可超過 12 層',
      unsupportedWithModel: '不支援的描述不可附帶可用模型',
      modelRequired: '可建立的描述必須提供模型',
    },
    edit: {
      confirmWithEdits: '需要確認或無法處理的回覆不可附帶修改。',
      duplicateOperation: (p: { id: string }) => `同一個零件不可在一次修改中出現兩次：${p.id}`,
      removeWithPart: '刪除零件不可附帶零件資料。',
      upsertWithoutPart: '新增或修改零件必須附上 ID 一致的完整零件資料。',
      notApplied: '這次回覆沒有可套用的修改。',
      removeUnknownPart: (p: { id: string }) => `找不到要刪除的零件：${p.id}`,
      orphan: (p: { name: string }) => `「${p.name}」仍依附在被刪除的零件上，請一併處理子零件。`,
      noParts: '修改後模型不可沒有任何零件。',
      noChange: '這次修改沒有改變任何內容。',
      /** R46: the validator's own text is not shown; the message is fixed. */
      invalidResult: '修改後的模型未通過驗證。',
    },
    changes: {
      added: (p: { names: string }) => `新增 ${p.names}`,
      updated: (p: { names: string }) => `調整 ${p.names}`,
      removed: (p: { names: string }) => `刪除 ${p.names}`,
      modelFields: '更新模型說明',
      separator: '；',
    },
  },
  en: {
    model: {
      duplicatePartId: p => `Duplicate part ID: ${p.id}`,
      cyclicHierarchy: 'The part hierarchy cannot contain a cycle.',
      unknownParent: p => `Parent part not found: ${p.id}`,
      hierarchyTooDeep: 'The part hierarchy cannot be more than 12 levels deep.',
      unsupportedWithModel: 'An unsupported description cannot include a usable model.',
      modelRequired: 'A description that can be built must include a model.',
    },
    edit: {
      confirmWithEdits: 'A reply that needs confirmation or cannot be handled cannot include edits.',
      duplicateOperation: p => `The same part cannot appear twice in one edit: ${p.id}`,
      removeWithPart: 'A removed part cannot include part data.',
      upsertWithoutPart: 'Adding or changing a part needs the full part data with a matching ID.',
      notApplied: 'This reply has no edit that can be applied.',
      removeUnknownPart: p => `The part to delete was not found: ${p.id}`,
      orphan: p => `${quote('en', p.name)} is still attached to a part being deleted. Handle its sub-parts too.`,
      noParts: 'The edited model cannot have no parts.',
      noChange: 'This edit does not change anything.',
      invalidResult: 'The edited model did not pass validation.',
    },
    changes: {
      added: p => `Added ${p.names}`,
      updated: p => `Changed ${p.names}`,
      removed: p => `Removed ${p.names}`,
      modelFields: 'Updated the model notes',
      separator: '; ',
    },
  },
});
