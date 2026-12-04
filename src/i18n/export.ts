import { defineText } from '../../shared/i18n/define';
import { plural, quote } from '../../shared/i18n/format';
/** An English quotation of a name or a number (the finding parameters are strings or numbers). */
const qe = (value: string | number): string => quote('en', String(value));
/** The loose parameters of a finding message: names, numbers and the method label. */
type FindingParams = Record<string, string | number>;
/**
 * The export kit's texts in both languages (english-ui Task 5, design 7.3): the dialog, its file rows and summary, the
 * export findings, the BOM (CSV and Markdown), the assembly sheet and the piece names. The zh-TW side is copied from
 * `src/export/*.ts` and `ExportDialog.tsx`, character for character. Object and part names arrive as parameters; the
 * sentences quote them with `quote`. Kit file paths are not here: they never change (R29).
 * The header rows of the BOM and the sheet are in `EXPORT_HEADERS`, one object per row (`defineText` takes no arrays).
 */
export const EXPORT_TEXT = defineText({
  'zh-TW': {
    dialog: {
      label: '匯出套件',
      scopeLabel: '匯出範圍',
      scopeWorkspace: '整個工作區',
      scopeAssembly: '目前物件的組合件',
      changed: '工作區已變更，正在重新準備匯出內容…',
      failed: '無法準備匯出內容，請重新整理頁面後再試。',
      imageMissing: '無法產生爆炸圖，其餘檔案不受影響。',
      progress: (p: { done: number; total: number }) => `正在準備列印檔…（${p.done}/${p.total}）`,
      stop: '停止準備',
      checks: '匯出檢查',
      hints: (p: { n: number }) => `顯示 ${p.n} 則提示`,
      download: '下載完整套件',
      files: '套件檔案',
      close: '關閉匯出',
      words: { error: '錯誤', warning: '警告', info: '提示' },
    },
    model: {
      fileDownload: (p: { path: string }) => `下載 ${p.path}`,
      problems: (p: { n: number }) => `有 ${p.n} 個問題，仍可繼續匯出。`,
      noPieces: '沒有需要列印的零件。',
      others: (p: { bought: number; machined: number; standard: number }) => `外購件 ${p.bought} 個、加工件 ${p.machined} 個、標準件 ${p.standard} 項`,
      summary: (p: { pieces: number; copies: number; others: string; cm3: string }) =>
        `列印件 ${p.pieces} 種（共 ${p.copies} 件）、${p.others}、列印總體積 ${p.cm3} cm³`,
    },
    finding: {
      PIECE_FAILED: (p: FindingParams) => `「${p.piece}」無法產生列印檔，已略過。`,
      FEATURES_SKIPPED: (p: FindingParams) => `接合「${p.a}」↔「${p.b}」有問題，孔位沒有加工。`,
      JOINT_UNCONFIRMED: (p: FindingParams) => `接合「${p.a}」↔「${p.b}」尚未確認，先以「${p.method}」匯出。`,
      JOINT_FUSED: (p: FindingParams) => `接合「${p.a}」↔「${p.b}」的兩個零件會連成同一個列印件，孔位沒有加工。`,
      JOINT_OVERLAP: (p: FindingParams) => `接合「${p.a}」↔「${p.b}」的兩個零件重疊 ${p.n} mm³，印出後無法組合。`,
      COMPONENT_BLOCKED: (p: FindingParams) => `外購件「${p.part}」和「${p.piece}」重疊，印出後放不進去。`,
      COMPONENT_SEALED: (p: FindingParams) => `外購件「${p.part}」被封在「${p.piece}」裡面，需要在列印中途放入，或把外殼分成殼體和上蓋。`,
      LOOSE_PIECE: (p: FindingParams) => `「${p.piece}」沒有和其他零件相連或接合，組裝時需要另外固定。`,
      TOO_LARGE: (p: FindingParams) => `「${p.piece}」最長 ${p.n} mm，可能超過一般印表機的列印範圍。`,
      BOUGHT: (p: FindingParams) => `「${p.part}」是外購件，不會產生列印檔。`,
      MACHINED: (p: FindingParams) => `「${p.part}」是金屬件，需另行加工，不會產生列印檔。`,
      FUSED: (p: FindingParams) => `「${p.piece}」由 ${p.n} 個相連的零件合併而成。`,
      stepPrefix: (p: { n: number }) => `步驟 ${p.n}：`,
      qualifiedPart: (p: { object: string; part: string }) => `${p.object}・${p.part}`,
    },
    bom: {
      noMaterial: '未指定（以 PLA 估）',
      boughtNote: '概念尺寸，購買前請確認型號與尺寸。',
      standardProblem: '接合有問題，請先修正。',
      concept: '概念設計：尺寸與數量請在列印與購買前確認。',
      category: { printed: '列印件', bought: '外購件', machined: '加工件', standard: '標準件' },
      mdTitle: '# 材料清單（BOM）',
      mdDate: (p: { date: string }) => `日期：${p.date}`,
      mdTotal: (p: { cm3: string }) => `列印總體積：${p.cm3} cm³`,
      mdHeading: { printed: '## 列印件', bought: '## 外購件', machined: '## 加工件', standard: '## 標準件', problems: '## 問題' },
      noIssues: '沒有錯誤或警告。',
      moreNotes: (p: { n: number }) => `另有 ${p.n} 則提示。`,
      severity: { error: '⛔ 錯誤', warning: '⚠ 警告', info: 'ℹ 提示' },
    },
    sheet: {
      stepProblem: '這個接合有問題，孔位沒有加工，請先修正後再匯出。',
      noSteps: '這個套件沒有接合步驟。',
      tolerance: '公差會因印表機與線材而不同。請先列印公差測試件，再依結果調整列印設定。',
      title: (p: { title: string }) => `組裝說明：${p.title}`,
      image: '爆炸圖',
      prepare: '準備',
      printed: '列印件',
      machinedMetal: '需加工的金屬件',
      toBuy: '需要購買',
      nothing: '沒有需要準備的零件。',
      steps: '組裝步驟',
      problems: '問題',
      noIssues: '沒有錯誤或警告。',
      moreNotes: (p: { n: number }) => `另有 ${p.n} 則提示。`,
      totalVolume: (p: { cm3: string }) => `列印總體積：${p.cm3} cm³`,
    },
    piece: {
      fused: (p: { name: string; n: number }) => `${p.name}（含 ${p.n} 個零件）`,
      objectName: (p: { name: string; object: string }) => `${p.name}（${p.object}）`,
    },
  },
  en: {
    dialog: {
      label: 'Export kit',
      scopeLabel: 'Export scope',
      scopeWorkspace: 'Whole workspace',
      scopeAssembly: "Active object's assembly",
      changed: 'The workspace changed. Preparing the export again…',
      failed: 'Could not prepare the export. Reload the page and try again.',
      imageMissing: 'The exploded view could not be made. The other files are not affected.',
      progress: p => `Preparing print files… (${p.done}/${p.total})`,
      stop: 'Stop preparing',
      checks: 'Export checks',
      hints: p => `Show ${plural('en', p.n, 'note', 'notes')}`,
      download: 'Download full kit',
      files: 'Kit files',
      close: 'Close export',
      words: { error: 'Error', warning: 'Warning', info: 'Note' },
    },
    model: {
      fileDownload: p => `Download ${p.path}`,
      problems: p => `${plural('en', p.n, 'problem', 'problems')} found. You can still export.`,
      noPieces: 'No parts need printing.',
      others: p => `${plural('en', p.bought, 'bought component', 'bought components')}, ${plural('en', p.machined, 'machined part', 'machined parts')}, ${plural('en', p.standard, 'standard part', 'standard parts')}`,
      summary: p => `${plural('en', p.pieces, 'print piece', 'print pieces')}, ${plural('en', p.copies, 'copy', 'copies')} in total, ${p.others}, total printed volume ${p.cm3} cm³`,
    },
    finding: {
      PIECE_FAILED: p => `${qe(p.piece)} could not be made into a print file, so it was skipped.`,
      FEATURES_SKIPPED: p => `The joint ${qe(p.a)} ↔ ${qe(p.b)} has a problem, so its holes were not machined.`,
      JOINT_UNCONFIRMED: p => `The joint ${qe(p.a)} ↔ ${qe(p.b)} is not confirmed. It is exported as ${qe(p.method)} for now.`,
      JOINT_FUSED: p => `The two parts of the joint ${qe(p.a)} ↔ ${qe(p.b)} print as one piece, so their holes were not machined.`,
      JOINT_OVERLAP: p => `The two parts of the joint ${qe(p.a)} ↔ ${qe(p.b)} overlap by ${p.n} mm³, so they cannot be assembled after printing.`,
      COMPONENT_BLOCKED: p => `The bought component ${qe(p.part)} overlaps ${qe(p.piece)}, so it will not fit after printing.`,
      COMPONENT_SEALED: p => `The bought component ${qe(p.part)} is sealed inside ${qe(p.piece)}. Put it in during printing, or split the shell into a body and a lid.`,
      LOOSE_PIECE: p => `${qe(p.piece)} is not connected to or joined with other parts, so it needs fixing separately during assembly.`,
      TOO_LARGE: p => `${qe(p.piece)} is ${p.n} mm long at its longest, which may be more than a typical printer can print.`,
      BOUGHT: p => `${qe(p.part)} is a bought component, so no print file is made.`,
      MACHINED: p => `${qe(p.part)} is a metal part that needs machining separately, so no print file is made.`,
      FUSED: p => `${qe(p.piece)} is made by merging ${plural('en', Number(p.n), 'connected part', 'connected parts')}.`,
      stepPrefix: p => `Step ${p.n}: `,
      qualifiedPart: p => `${p.object} / ${p.part}`,
    },
    bom: {
      noMaterial: 'Not set (estimated as PLA)',
      boughtNote: 'Concept size. Check the model and size before buying.',
      standardProblem: 'The joint has a problem. Fix it first.',
      concept: 'Concept design: check sizes and quantities before printing and buying.',
      category: { printed: 'Printed', bought: 'Bought component', machined: 'Machined part', standard: 'Standard part' },
      mdTitle: '# Bill of materials (BOM)',
      mdDate: p => `Date: ${p.date}`,
      mdTotal: p => `Total printed volume: ${p.cm3} cm³`,
      mdHeading: { printed: '## Print pieces', bought: '## Bought components', machined: '## Machined parts', standard: '## Standard parts', problems: '## Problems' },
      noIssues: 'No errors or warnings.',
      moreNotes: p => `${plural('en', p.n, 'more note', 'more notes')}.`,
      severity: { error: '⛔ Error', warning: '⚠ Warning', info: 'ℹ Note' },
    },
    sheet: {
      stepProblem: 'This joint has a problem. Its holes are not machined. Fix it before exporting.',
      noSteps: 'This kit has no joint steps.',
      tolerance: 'Tolerances differ between printers and filaments. Print a tolerance test piece first, then adjust the print settings to match.',
      title: p => `Assembly guide: ${p.title}`,
      image: 'Exploded view',
      prepare: 'Preparation',
      printed: 'Print pieces',
      machinedMetal: 'Metal parts to machine',
      toBuy: 'To buy',
      nothing: 'Nothing needs preparing.',
      steps: 'Assembly steps',
      problems: 'Problems',
      noIssues: 'No errors or warnings.',
      moreNotes: p => `${plural('en', p.n, 'more note', 'more notes')}.`,
      totalVolume: p => `Total printed volume: ${p.cm3} cm³`,
    },
    piece: {
      fused: p => `${p.name} (fused from ${plural('en', p.n, 'part', 'parts')})`,
      objectName: p => `${p.name} (${p.object})`,
    },
  },
});

/**
 * The header rows of the BOM and the assembly sheet: one object per row, keyed by the column position, because
 * `defineText` takes no arrays. The writers read a row with `Object.values`.
 */
export const EXPORT_HEADERS = defineText({
  'zh-TW': {
  csvHeader: { 0: '類別', 1: '編號', 2: '名稱', 3: '物件', 4: '材料', 5: '尺寸 (mm)', 6: '數量', 7: '單件體積 (cm³)', 8: '檔案', 9: '包含零件', 10: '用於步驟', 11: '備註' },
  mdPrinted: { 0: '編號', 1: '名稱', 2: '物件', 3: '材料', 4: '尺寸 (mm)', 5: '數量', 6: '單件體積 (cm³)', 7: '檔案', 8: '包含零件' },
  mdBought: { 0: '名稱', 1: '物件', 2: '尺寸 (mm)', 3: '數量', 4: '備註' },
  mdMachined: { 0: '名稱', 1: '物件', 2: '材料', 3: '尺寸 (mm)', 4: '加工' },
  mdStandard: { 0: '名稱', 1: '數量', 2: '用於步驟', 3: '備註' },
  sheetPrinted: { 0: '編號', 1: '名稱', 2: '材料', 3: '數量' },
  sheetMachined: { 0: '名稱', 1: '材料', 2: '尺寸 (mm)', 3: '加工' },
  sheetToBuy: { 0: '名稱', 1: '尺寸 (mm)', 2: '數量', 3: '備註' },
  },
  en: {
  csvHeader: { 0: 'Category', 1: 'No.', 2: 'Name', 3: 'Object', 4: 'Material', 5: 'Size (mm)', 6: 'Quantity', 7: 'Volume per piece (cm³)', 8: 'File', 9: 'Parts included', 10: 'Used in steps', 11: 'Note' },
  mdPrinted: { 0: 'No.', 1: 'Name', 2: 'Object', 3: 'Material', 4: 'Size (mm)', 5: 'Quantity', 6: 'Volume per piece (cm³)', 7: 'File', 8: 'Parts included' },
  mdBought: { 0: 'Name', 1: 'Object', 2: 'Size (mm)', 3: 'Quantity', 4: 'Note' },
  mdMachined: { 0: 'Name', 1: 'Object', 2: 'Material', 3: 'Size (mm)', 4: 'Machining' },
  mdStandard: { 0: 'Name', 1: 'Quantity', 2: 'Used in steps', 3: 'Note' },
  sheetPrinted: { 0: 'No.', 1: 'Name', 2: 'Material', 3: 'Quantity' },
  sheetMachined: { 0: 'Name', 1: 'Material', 2: 'Size (mm)', 3: 'Machining' },
  sheetToBuy: { 0: 'Name', 1: 'Size (mm)', 2: 'Quantity', 3: 'Note' },
  },
});
