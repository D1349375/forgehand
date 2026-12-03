import { jointFeatures, type FeatureSet, type JointFeatureSet } from './features';
import type { Joint } from './joint';
import { partName, sideInfo, type SideInfo } from './joint-rules';
import type { PrinterProfile } from './printer';
import { INSERTS, MAGNETS, PINS, type GlueId } from './standard-parts';
import type { Workspace } from './workspace';
import { KIT_TEXT } from './i18n/kit';
import type { Lang } from './i18n/lang';
import { quote } from './i18n/format';
/**
 * The kit of a workspace: what to buy and how to put it together (assembly-joints
 * requirements 68 and 69, design 6.3 and 6.4). Pure; the `export` spec imports this one module
 * for everything it needs from the joint rules.
 */
export { assemblyOf } from './assembly';
export { jointFeatures } from './features';
export { checkJoints } from './joint-rules';

export interface BomItem {
  kind: 'screw' | 'insert' | 'magnet' | 'pin' | 'glue';
  /** `M3x8`, `M3x5.7`, `d6x3`, `d3x10`, `ca`. */
  standardId: string;
  /** The label in the language of the call (`lang`, english-ui R13). */
  label: string;
  quantity: number;
  /** Joints that need the item, in workspace order. */
  jointIds: string[];
}

const KIND_ORDER: Record<BomItem['kind'], number> = { screw: 0, insert: 1, magnet: 2, pin: 3, glue: 4 };
const GLUE_ORDER: Record<GlueId, number> = { ca: 0, epoxy: 1, solvent: 2 };

/** An item with its size key (diameter, then length or thickness), for ordering inside a kind. */
interface Sized extends BomItem { size: [number, number] }

/**
 * The standard parts to buy, aggregated across joints by standard id. Ordered screws, inserts,
 * magnets, pins, glue, then by size. A screw or pin item is left out when no standard length
 * fits (`NO_LENGTH`; the finding says why). Magnets count one per side and position. Glue is
 * one item per glue type, quantity 1. `lang` is the language of the labels; it comes before the
 * optional `features`, which callers that have not computed them leave out.
 */
export function jointBom(ws: Workspace, profile: PrinterProfile, lang: Lang, features: FeatureSet = jointFeatures(ws, profile)): BomItem[] {
  const words = KIT_TEXT[lang];
  const items = new Map<string, Sized>();
  const add = (joint: Joint, kind: BomItem['kind'], standardId: string, label: string, quantity: number, size: [number, number]) => {
    if (quantity <= 0) return;
    const known = items.get(`${kind}:${standardId}`);
    if (known) {
      known.quantity = kind === 'glue' ? 1 : known.quantity + quantity;
      if (!known.jointIds.includes(joint.id)) known.jointIds.push(joint.id);
    } else {
      items.set(`${kind}:${standardId}`, { kind, standardId, label, quantity, jointIds: [joint.id], size });
    }
  };
  for (const joint of ws.joints) {
    const set = features.joints.get(joint.id);
    if (!set) continue;
    const { method } = joint;
    const positions = set.derived.positions;
    if (method.kind === 'screw-insert') {
      const diameter = Number(method.size.slice(1));
      const length = set.derived.screwLengthMm;
      if (length !== null) add(joint, 'screw', `${method.size}x${length}`, words.bom.screw({ size: method.size, length }), positions, [diameter, length]);
      const insert = INSERTS[method.size];
      const inserts = set.features.filter(feature => feature.kind === 'insert-hole').length;
      add(joint, 'insert', `${method.size}x${insert.lengthMm}`, words.bom.insert({ size: method.size, length: insert.lengthMm, vendor: insert.vendor }), inserts, [diameter, insert.lengthMm]);
    } else if (method.kind === 'magnet') {
      const magnet = MAGNETS[method.magnet];
      add(joint, 'magnet', method.magnet, words.bom.magnet({ diameter: magnet.diameterMm, thickness: magnet.thicknessMm }), 2 * positions, [magnet.diameterMm, magnet.thicknessMm]);
    } else if (method.kind === 'pin') {
      const pin = PINS[method.pin];
      const length = set.derived.pinLengthMm;
      if (length !== null) add(joint, 'pin', `d${pin.diameterMm}x${length}`, words.bom.pin({ diameter: pin.diameterMm, length: `×${length}` }), positions, [pin.diameterMm, length]);
    } else {
      add(joint, 'glue', method.glue, words.bomGlue[method.glue], 1, [GLUE_ORDER[method.glue], 0]);
    }
  }
  return [...items.values()]
    .sort((x, y) => KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.size[0] - y.size[0] || x.size[1] - y.size[1])
    .map(({ size: _size, ...item }) => item);
}

const compare = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

function noteFor(ws: Workspace, joint: Joint, set: JointFeatureSet, lang: Lang): string | null {
  const a = sideInfo(ws, joint.a, 'a');
  const b = sideInfo(ws, joint.b, 'b');
  if (!a || !b) return null;
  const cross = joint.a.objectId !== joint.b.objectId;
  const words = KIT_TEXT[lang];
  const name = (info: SideInfo) => quote(lang, partName(info, cross));
  const { method } = joint;
  const count = set.derived.positions > 0 ? set.derived.positions : method.kind === 'glue' ? 1 : method.count;
  switch (method.kind) {
    case 'screw-insert': {
      const insertSide = method.insertSide === 'a' ? a : b;
      const screwSide = method.insertSide === 'a' ? b : a;
      const length = set.derived.screwLengthMm;
      const screw = words.screwPhrase({ count, size: method.size, lengthPart: length !== null ? `×${length}` : '' });
      if (insertSide.kind === 'metal') return words.note.screwMetal({ screw, screwSide: name(screwSide), insertSide: name(insertSide), size: method.size });
      const sentence = screwSide.kind === 'component' ? words.note.screwInsertThrough : words.note.screwInsertFrom;
      return sentence({ count, size: method.size, insertSide: name(insertSide), screw, screwSide: name(screwSide) });
    }
    case 'magnet': {
      const magnet = MAGNETS[method.magnet];
      return words.note.magnet({ count: 2 * count, diameter: magnet.diameterMm, thickness: magnet.thicknessMm, a: name(a), b: name(b) });
    }
    case 'pin': {
      const pin = PINS[method.pin];
      const length = set.derived.pinLengthMm;
      const part = words.pinPhrase({ count, diameter: pin.diameterMm, lengthPart: length !== null ? `×${length}` : '' });
      return method.fit === 'press-slide'
        ? words.note.pinSlide({ part, a: name(a), b: name(b) })
        : words.note.pinPress({ part, a: name(a), b: name(b) });
    }
    case 'glue':
      return words.note.glue({ glue: words.glueName[method.glue], a: name(a), b: name(b) });
  }
}

/**
 * One instruction per joint, joints ordered by `createdAt`, then id. Part names are qualified
 * with the object's name when the two sides belong to different objects. A joint whose face no
 * longer exists has no note. `lang` is the language of the sentences; it comes before the optional `features`.
 */
export function assemblyNotes(
  ws: Workspace, profile: PrinterProfile, lang: Lang, features: FeatureSet = jointFeatures(ws, profile),
): Array<{ jointId: string; text: string }> {
  const notes: Array<{ jointId: string; text: string }> = [];
  const ordered = [...ws.joints].sort((x, y) => compare(x.createdAt, y.createdAt) || compare(x.id, y.id));
  for (const joint of ordered) {
    const set = features.joints.get(joint.id);
    const text = set ? noteFor(ws, joint, set, lang) : null;
    if (text !== null) notes.push({ jointId: joint.id, text });
  }
  return notes;
}
