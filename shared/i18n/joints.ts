import { defineText } from './define';
import { plural, quote } from './format';

/** The values a finding message reads. Item, material and glue arrive already in the language of the message. */
export interface FindingArgs {
  n: number;
  /** The item in the singular, for example the heat-set insert. */
  item: string;
  /** The same item in the plural, for English counts such as `2 heat-set inserts`. */
  itemPlural: string;
  part: string;
  material: string;
  glue: string;
  sameObject: boolean;
}

/**
 * User-facing text of the joint rules, the joint faces and the standard parts used by joints, in both
 * languages (assembly-joints requirements 39 to 42 and 14 to 15; english-ui R13 and R55). `shared/joint-rules.ts`
 * returns codes; `findingText` and `reasonText` render them here. Part names are user content: they arrive
 * as plain text and are quoted by the message, never stored here.
 */
export const JOINT_TEXT = defineText({
  'zh-TW': {
    items: { insert: '熱壓螺母', counterbore: '螺絲頭沉孔', magnet: '磁鐵', pin: '定位銷', screw: '螺絲', joint: '接合' },
    itemsPlural: { insert: '熱壓螺母', counterbore: '螺絲頭沉孔', magnet: '磁鐵', pin: '定位銷', screw: '螺絲', joint: '接合' },
    faces: { '+x': '右面', '-x': '左面', '+y': '頂面', '-y': '底面', '+z': '前面', '-z': '後面' },
    glues: { ca: '瞬間膠', epoxy: 'AB 膠', solvent: '溶劑黏合' },
    standardInserts: { M2: 'M2×3 熱壓螺母', M3: 'M3×5.7 熱壓螺母' },
    findings: {
      APART: (p: FindingArgs) => (p.sameObject ? '接合面已分開，請調整零件。' : '已分開，可按「重新對齊」。'),
      NO_FACE: () => '接合面已不存在，請刪除這個接合。',
      NO_ROOM: (p: FindingArgs) => `接合面太小，放不下 ${p.n} 個${p.item}。`,
      TOO_THIN: (p: FindingArgs) => `「${p.part}」太薄，放不下${p.item}。`,
      NO_LENGTH: (p: FindingArgs) => `沒有合適長度的標準${p.item}。`,
      OVERLAP: () => '與另一個接合的孔位重疊。',
      COMPONENT_FEATURE: (p: FindingArgs) => `「${p.part}」是外購件，無法加工${p.item}。`,
      GLUE_POOR: (p: FindingArgs) => `「${p.material}」不易用${p.glue}黏合。`,
      SOLVENT_NOT_ABS: () => '溶劑黏合只適用於兩側都是 ABS。',
      METAL_GLUE: () => '金屬與塑膠建議用螺絲或銷固定。',
      INSERT_UNSUITABLE: (p: FindingArgs) => `「${p.material}」不適合熱壓螺母。`,
      BOSS_COLLIDES: (p: FindingArgs) => `螺柱會碰到「${p.part}」。`,
      SAME_MATERIAL: () => '同材質接合最容易。',
      NO_MATERIAL: () => '未指定材料，先以一般 FDM 塑膠估算。',
      PETG_EXTRA: (p: FindingArgs) => `PETG 已加大配合間隙 ${p.n} mm。`,
      RESIN_PROFILE: () => '列印設定是依 FDM 調整的，樹脂列印請另行測試。',
      MACHINED: () => '金屬零件需另行加工。',
      BOSS_ADDED: () => '已在背面加上螺柱。',
      THROUGH_HOLE: () => '螺絲孔貫穿到背面。',
    },
    reasons: {
      assumedBoth: '尚未得知負重與拆裝需求，先假設中等負重、偶爾拆裝。',
      assumedLoad: '尚未得知負重需求，先假設中等負重。',
      assumedDisassembly: '尚未得知拆裝需求，先假設偶爾拆裝。',
      kindScrewInsert: '螺絲配熱壓螺母最牢固，也能重複拆裝。',
      kindMagnet: '磁鐵拆裝最方便，適合輕負重。',
      kindPin: '定位銷對位準確，壓入後很牢固。',
      kindGlue: '膠合不需加工，但之後無法拆開。',
      slide: '一側滑配，可以拆開。',
      tapped: '金屬側使用攻牙孔，不需熱壓螺母。',
      insertUnsuitable: (p: { material: string }) => `「${p.material}」不適合熱壓螺母，改用其他方式。`,
    },
  },
  en: {
    items: { insert: 'heat-set insert', counterbore: 'screw-head counterbore', magnet: 'magnet', pin: 'dowel pin', screw: 'screw', joint: 'joint' },
    itemsPlural: { insert: 'heat-set inserts', counterbore: 'screw-head counterbores', magnet: 'magnets', pin: 'dowel pins', screw: 'screws', joint: 'joints' },
    faces: { '+x': 'Right face', '-x': 'Left face', '+y': 'Top face', '-y': 'Bottom face', '+z': 'Front face', '-z': 'Back face' },
    glues: { ca: 'instant glue (CA)', epoxy: 'epoxy (AB glue)', solvent: 'solvent welding' },
    standardInserts: { M2: 'M2×3 heat-set insert', M3: 'M3×5.7 heat-set insert' },
    findings: {
      APART: p => (p.sameObject ? 'The joint faces have come apart. Adjust the parts.' : 'Apart. You can press “Realign”.'),
      NO_FACE: () => 'The joint face no longer exists. Delete this joint.',
      NO_ROOM: p => `The joint face is too small to hold ${plural('en', p.n, p.item, p.itemPlural)}.`,
      TOO_THIN: p => `${quote('en', p.part)} is too thin for the ${p.item}.`,
      NO_LENGTH: p => `No standard ${p.item} of a suitable length.`,
      OVERLAP: () => 'Overlaps the holes of another joint.',
      COMPONENT_FEATURE: p => `${quote('en', p.part)} is a bought component, so the ${p.item} cannot be machined into it.`,
      GLUE_POOR: p => `${p.material} does not bond well with ${p.glue}.`,
      SOLVENT_NOT_ABS: () => 'Solvent welding only works when both sides are ABS.',
      METAL_GLUE: () => 'Metal and plastic are best fixed with screws or pins.',
      INSERT_UNSUITABLE: p => `${p.material} is not suitable for heat-set inserts.`,
      BOSS_COLLIDES: p => `The boss would hit ${quote('en', p.part)}.`,
      SAME_MATERIAL: () => 'Joining the same material is the easiest.',
      NO_MATERIAL: () => 'No material is set, so the estimate uses general FDM plastic.',
      PETG_EXTRA: p => `PETG clearance has been increased by ${p.n} mm.`,
      RESIN_PROFILE: () => 'The print settings are tuned for FDM. Test resin printing separately.',
      MACHINED: () => 'Metal parts need machining separately.',
      BOSS_ADDED: () => 'A boss has been added on the back.',
      THROUGH_HOLE: () => 'The screw hole goes through to the back.',
    },
    reasons: {
      assumedBoth: 'The load and disassembly needs are unknown, so a medium load and occasional disassembly are assumed.',
      assumedLoad: 'The load need is unknown, so a medium load is assumed.',
      assumedDisassembly: 'The disassembly need is unknown, so occasional disassembly is assumed.',
      kindScrewInsert: 'Screws with heat-set inserts are the strongest and can be taken apart again.',
      kindMagnet: 'Magnets are the easiest to take apart and suit light loads.',
      kindPin: 'Dowel pins line up accurately and hold firmly once pressed in.',
      kindGlue: 'Glue needs no machining, but the joint cannot be taken apart later.',
      slide: 'One side is a sliding fit, so it can be taken apart.',
      tapped: 'The metal side uses a tapped hole, so no heat-set insert is needed.',
      insertUnsuitable: p => `${p.material} is not suitable for heat-set inserts, so use another method.`,
    },
  },
});
