import { defineText } from './define';
import { plural, quote } from './format';

/**
 * Texts of the export plan (`shared/export-plan.ts`) in both languages: the method labels, the machined
 * feature labels, the joint label, the empty-workspace error and the summary note (assembly-joints
 * requirements 56 and 58; english-ui R13, R32). Names of parts and objects are user content and are passed in.
 */
export const EXPORT_PLAN_TEXT = defineText({
  'zh-TW': {
    noModel: '目前沒有模型，請先生成設計。',
    missingPart: '（已不存在的零件）',
    method: { 'screw-insert': '熱壓螺母＋螺絲', magnet: '磁鐵', pin: '定位銷', glue: '膠合' },
    /** `「A」↔「B」`, the label of a joint. */
    jointLabel: (p: { a: string; b: string }) => `「${p.a}」↔「${p.b}」`,
    machined: {
      tappedHoleOf: (p: { size: string }) => `${p.size} 攻牙孔`,
      tappedHole: '攻牙孔',
      drilledHole: (p: { diameter: string }) => `Ø${p.diameter} mm 通孔`,
      magnetPocket: (p: { diameter: string; depth: string }) => `Ø${p.diameter}×${p.depth} mm 磁鐵槽`,
      pinHole: (p: { diameter: string }) => `Ø${p.diameter} mm 銷孔`,
      /** One feature label with its count, for example `M3 攻牙孔 ×2`. */
      count: (p: { label: string; count: number }) => `${p.label} ×${p.count}`,
    },
    /** The note of the export summary. `printed` is the number of printed parts. */
    summaryNote: (p: { printed: number }) => `列印零件 ${p.printed} 個（相連的零件會合併成一個列印件，實際數量以匯出視窗為準）`,
  },
  en: {
    noModel: 'There is no model yet. Generate a design first.',
    missingPart: '(part no longer exists)',
    method: { 'screw-insert': 'Heat-set insert + screw', magnet: 'Magnet', pin: 'Dowel pin', glue: 'Glue' },
    jointLabel: p => `${quote('en', p.a)} ↔ ${quote('en', p.b)}`,
    machined: {
      tappedHoleOf: p => `${p.size} tapped hole`,
      tappedHole: 'Tapped hole',
      drilledHole: p => `Ø${p.diameter} mm through hole`,
      magnetPocket: p => `Ø${p.diameter}×${p.depth} mm magnet pocket`,
      pinHole: p => `Ø${p.diameter} mm pin hole`,
      count: p => `${p.label} ×${p.count}`,
    },
    summaryNote: p => `${plural('en', p.printed, 'printed part', 'printed parts')} (joined parts are merged into one print piece; the export dialog gives the exact count)`,
  },
});
