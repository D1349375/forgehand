import { defineText } from './define';
import { plural } from './format';

/**
 * Text of the export kit: the bill of materials labels and the assembly notes (assembly-joints requirements 68
 * and 69; english-ui R13). Parts and objects are user content: the caller passes each name already quoted
 * with `quote(lang, name)`, and the sentences only place it. `screwPhrase`, `pinPhrase` and the note
 * sentences take the phrases the caller built, so the English word order stays in this table.
 */
export const KIT_TEXT = defineText({
  'zh-TW': {
    bomGlue: { ca: '瞬間膠（CA）', epoxy: 'AB 膠（環氧樹脂）', solvent: '溶劑（ABS 用，例如丙酮）' },
    bom: {
      screw: (p: { size: string; length: number }) => `${p.size}×${p.length} 內六角螺絲（ISO 4762）`,
      insert: (p: { size: string; length: number; vendor: string }) => `${p.size}×${p.length} 熱壓螺母（${p.vendor}）`,
      magnet: (p: { diameter: number; thickness: number }) => `${p.diameter}×${p.thickness} mm 圓形釹磁鐵`,
      pin: (p: { diameter: number; length: string }) => `Ø${p.diameter}${p.length} mm 定位銷（ISO 8734）`,
    },
    glueName: { ca: '瞬間膠', epoxy: 'AB 膠', solvent: '溶劑' },
    screwPhrase: (p: { count: number; size: string; lengthPart: string }) => `${p.count} 支 ${p.size}${p.lengthPart} 螺絲`,
    pinPhrase: (p: { count: number; diameter: number; lengthPart: string }) => `${p.count} 支 Ø${p.diameter}${p.lengthPart} mm 定位銷`,
    note: {
      screwMetal: (p: { screw: string; screwSide: string; insertSide: string; size: string }) =>
        `用 ${p.screw}從${p.screwSide}鎖入${p.insertSide}的 ${p.size} 螺紋孔（需先攻牙）。`,
      screwInsertFrom: (p: { count: number; size: string; insertSide: string; screw: string; screwSide: string }) =>
        `先用烙鐵把 ${p.count} 顆 ${p.size} 熱壓螺母壓入${p.insertSide}，再用 ${p.screw}從${p.screwSide}鎖上。`,
      screwInsertThrough: (p: { count: number; size: string; insertSide: string; screw: string; screwSide: string }) =>
        `先用烙鐵把 ${p.count} 顆 ${p.size} 熱壓螺母壓入${p.insertSide}，再用 ${p.screw}穿過${p.screwSide}原有的孔鎖上。`,
      magnet: (p: { count: number; diameter: number; thickness: number; a: string; b: string }) =>
        `把 ${p.count} 顆 ${p.diameter}×${p.thickness} mm 磁鐵壓入${p.a}與${p.b}的孔位，壓入前先確認兩側磁極相吸。`,
      pinSlide: (p: { part: string; a: string; b: string }) => `把 ${p.part}壓入${p.a}，再把${p.b}套上；這一側是滑配，可以拆開。`,
      pinPress: (p: { part: string; a: string; b: string }) => `把 ${p.part}壓入${p.a}，再對準${p.b}壓合。`,
      glue: (p: { glue: string; a: string; b: string }) => `在${p.a}與${p.b}的接觸面塗上${p.glue}，對準後壓緊直到固化。`,
    },
  },
  en: {
    bomGlue: { ca: 'instant glue (CA)', epoxy: 'AB glue (epoxy)', solvent: 'solvent (for ABS, such as acetone)' },
    bom: {
      screw: p => `${p.size}×${p.length} socket head cap screw (ISO 4762)`,
      insert: p => `${p.size}×${p.length} heat-set insert (${p.vendor})`,
      magnet: p => `${p.diameter}×${p.thickness} mm round neodymium magnet`,
      pin: p => `Ø${p.diameter}${p.length} mm dowel pin (ISO 8734)`,
    },
    glueName: { ca: 'instant glue', epoxy: 'AB glue', solvent: 'solvent' },
    screwPhrase: p => plural('en', p.count, `${p.size}${p.lengthPart} screw`, `${p.size}${p.lengthPart} screws`),
    pinPhrase: p => plural('en', p.count, `Ø${p.diameter}${p.lengthPart} mm dowel pin`, `Ø${p.diameter}${p.lengthPart} mm dowel pins`),
    note: {
      screwMetal: p => `Fasten with ${p.screw} from ${p.screwSide} into the ${p.size} tapped hole in ${p.insertSide}; tap the hole first.`,
      screwInsertFrom: p => `First press ${plural('en', p.count, `${p.size} heat-set insert`, `${p.size} heat-set inserts`)} into ${p.insertSide} with a soldering iron, then fasten with ${p.screw} from ${p.screwSide}.`,
      screwInsertThrough: p => `First press ${plural('en', p.count, `${p.size} heat-set insert`, `${p.size} heat-set inserts`)} into ${p.insertSide} with a soldering iron, then fasten with ${p.screw} through the original hole in ${p.screwSide}.`,
      magnet: p => `Press ${plural('en', p.count, `${p.diameter}×${p.thickness} mm magnet`, `${p.diameter}×${p.thickness} mm magnets`)} into the holes of ${p.a} and ${p.b}. Before pressing, check that the two sides attract.`,
      pinSlide: p => `Press ${p.part} into ${p.a}, then fit ${p.b} over it. This side is a sliding fit, so it can be taken apart.`,
      pinPress: p => `Press ${p.part} into ${p.a}, then line up ${p.b} and press them together.`,
      glue: p => `Apply ${p.glue} to the contact faces of ${p.a} and ${p.b}, press them together, and hold until the glue sets.`,
    },
  },
});
