import * as THREE from 'three';
import { partBoxes, worldMatrices } from './bounds';
import { jointFeatures, partThickness, type FeatureProblem, type FeatureSet, type JointFeature } from './features';
import type { Joint, JointMethod, JointNeeds, JointSide } from './joint';
import { MATERIALS, materialLabel, type MaterialId, type Rating } from './materials';
import type { Part } from './model';
import type { PrinterProfile } from './printer';
import type { GlueId } from './standard-parts';
import { findObject, WorkspaceError, type SceneObject, type Workspace } from './workspace';
import { JOINT_TEXT, type FindingArgs } from './i18n/joints';
import type { Lang } from './i18n/lang';

/**
 * Checks and recommendations for joints (assembly-joints requirements 39 to 42,
 * design 6.1 and 6.2). Pure: only Three.js math classes, no DOM, no model calls.
 * Checks are advisory; they never block a joint. A finding carries a code and
 * parameters (english-ui R55); `findingText` and `reasonText` render them in a language.
 * The `message` field and the `reasons` strings are the Traditional Chinese text, kept for
 * existing callers and tests. Messages never contain object, part or joint ids.
 */

export type FindingCode =
  | 'APART' | 'NO_FACE' | 'NO_ROOM' | 'TOO_THIN' | 'NO_LENGTH' | 'OVERLAP' | 'COMPONENT_FEATURE'
  | 'GLUE_POOR' | 'SOLVENT_NOT_ABS' | 'METAL_GLUE' | 'INSERT_UNSUITABLE' | 'BOSS_COLLIDES'
  | 'SAME_MATERIAL' | 'NO_MATERIAL' | 'PETG_EXTRA' | 'RESIN_PROFILE' | 'MACHINED' | 'BOSS_ADDED' | 'THROUGH_HOLE';

export type Severity = 'error' | 'warning' | 'info';

/** The item word of a finding: a key of the joint table, rendered in the message's language. */
export type ItemKey = keyof (typeof JOINT_TEXT)['zh-TW']['items'];

/** The values a finding needs. Ids and codes, not text. An unused field keeps its empty value. */
export interface FindingParams {
  n: number;
  item: ItemKey | '';
  /** A part name (user content), already qualified with its object's name when needed. */
  part: string;
  material: MaterialId | '';
  glue: GlueId | '';
  sameObject: boolean;
}

export interface Finding { jointId: string; severity: Severity; code: FindingCode; params: FindingParams; message: string }

export const FINDING_SEVERITY: Record<FindingCode, Severity> = {
  APART: 'error', NO_FACE: 'error', NO_ROOM: 'error', TOO_THIN: 'error', NO_LENGTH: 'error', OVERLAP: 'error', COMPONENT_FEATURE: 'error',
  GLUE_POOR: 'warning', SOLVENT_NOT_ABS: 'warning', METAL_GLUE: 'warning', INSERT_UNSUITABLE: 'warning', BOSS_COLLIDES: 'warning',
  SAME_MATERIAL: 'info', NO_MATERIAL: 'info', PETG_EXTRA: 'info', RESIN_PROFILE: 'info', MACHINED: 'info', BOSS_ADDED: 'info', THROUGH_HOLE: 'info',
};

const NO_PARAMS: FindingParams = { n: 0, item: '', part: '', material: '', glue: '', sameObject: false };

interface FindingDraft { code: FindingCode; params: FindingParams }

const draft = (code: FindingCode, params: Partial<FindingParams> = {}): FindingDraft => ({ code, params: { ...NO_PARAMS, ...params } });

/** The text of a finding in one language (english-ui R55). `message` on a `Finding` is `findingText(…, 'zh-TW')`. */
export function findingText(finding: Pick<Finding, 'code' | 'params'>, lang: Lang): string {
  const p = finding.params;
  const words = JOINT_TEXT[lang];
  return words.findings[finding.code]({
    n: p.n,
    item: p.item ? words.items[p.item] : '',
    itemPlural: p.item ? words.itemsPlural[p.item] : '',
    part: p.part,
    material: p.material ? materialLabel(p.material, lang) : '',
    glue: p.glue ? words.glues[p.glue] : '',
    sameObject: p.sameObject,
  });
}

/**
 * The Traditional Chinese text of each code, with the item, material and glue already as text: the shape of the
 * old table, kept so existing callers and tests keep working. New code uses `findingText`.
 */
const zhFinding = (code: FindingCode) => (p: Omit<FindingArgs, 'itemPlural'>): string =>
  JOINT_TEXT['zh-TW'].findings[code]({ ...p, itemPlural: p.item });
export const FINDING_MESSAGES: Record<FindingCode, (p: Omit<FindingArgs, 'itemPlural'>) => string> = {
  APART: zhFinding('APART'), NO_FACE: zhFinding('NO_FACE'), NO_ROOM: zhFinding('NO_ROOM'), TOO_THIN: zhFinding('TOO_THIN'),
  NO_LENGTH: zhFinding('NO_LENGTH'), OVERLAP: zhFinding('OVERLAP'), COMPONENT_FEATURE: zhFinding('COMPONENT_FEATURE'),
  GLUE_POOR: zhFinding('GLUE_POOR'), SOLVENT_NOT_ABS: zhFinding('SOLVENT_NOT_ABS'), METAL_GLUE: zhFinding('METAL_GLUE'),
  INSERT_UNSUITABLE: zhFinding('INSERT_UNSUITABLE'), BOSS_COLLIDES: zhFinding('BOSS_COLLIDES'), SAME_MATERIAL: zhFinding('SAME_MATERIAL'),
  NO_MATERIAL: zhFinding('NO_MATERIAL'), PETG_EXTRA: zhFinding('PETG_EXTRA'), RESIN_PROFILE: zhFinding('RESIN_PROFILE'),
  MACHINED: zhFinding('MACHINED'), BOSS_ADDED: zhFinding('BOSS_ADDED'), THROUGH_HOLE: zhFinding('THROUGH_HOLE'),
};

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

// ---------------------------------------------------------------------------
// Sides
// ---------------------------------------------------------------------------

type SideKind = 'printed' | 'metal' | 'component';

export interface SideInfo {
  tag: 'a' | 'b';
  side: JointSide;
  object: SceneObject;
  part: Part;
  kind: SideKind;
  /** The object's material; `null` when not set. */
  material: MaterialId | null;
}

export function sideInfo(ws: Workspace, side: JointSide, tag: 'a' | 'b'): SideInfo | null {
  const object = findObject(ws, side.objectId);
  const part = object?.model.parts.find(candidate => candidate.id === side.partId);
  if (!object || !part) return null;
  const material = object.material ?? null;
  // Interior parts are bought components whatever the object's material says (requirement 12).
  const kind: SideKind = part.role === 'interior' ? 'component' : material !== null && MATERIALS[material].process === 'metal' ? 'metal' : 'printed';
  return { tag, side, object, part, kind, material };
}

/** A part's name for a message: qualified with its object's name when the joint joins two objects. */
export const partName = (info: SideInfo, crossObject: boolean) => (crossObject ? `${info.object.model.name}・${info.part.name}` : info.part.name);

/** The item a method puts on a side, for `TOO_THIN` and `COMPONENT_FEATURE` findings. */
function itemOn(method: JointMethod, tag: 'a' | 'b'): ItemKey {
  switch (method.kind) {
    case 'screw-insert': return tag === method.insertSide ? 'insert' : 'counterbore';
    case 'magnet': return 'magnet';
    case 'pin': return 'pin';
    case 'glue': return 'joint';
  }
}

/** The finding of a feature problem of a joint. */
function problemFinding(sides: { a: SideInfo | null; b: SideInfo | null }, joint: Pick<Joint, 'a' | 'b' | 'method'>, problem: FeatureProblem): FindingDraft {
  const crossObject = joint.a.objectId !== joint.b.objectId;
  const info = problem.side ? sides[problem.side] : null;
  const part = info ? partName(info, crossObject) : '';
  const method = joint.method;
  switch (problem.code) {
    case 'APART': return draft('APART', { sameObject: !crossObject });
    case 'NO_FACE': return draft('NO_FACE');
    case 'OVERLAP': return draft('OVERLAP');
    case 'NO_ROOM': return draft('NO_ROOM', { n: method.kind === 'glue' ? 1 : method.count, item: method.kind === 'screw-insert' ? 'insert' : itemOn(method, 'a') });
    case 'NO_LENGTH': return draft('NO_LENGTH', { item: method.kind === 'pin' ? 'pin' : 'screw' });
    case 'TOO_THIN': return draft('TOO_THIN', { part, item: problem.side ? itemOn(method, problem.side) : 'joint' });
    case 'COMPONENT_FEATURE': return draft('COMPONENT_FEATURE', { part, item: problem.side ? itemOn(method, problem.side) : 'joint' });
  }
}

// ---------------------------------------------------------------------------
// 6.1 Findings
// ---------------------------------------------------------------------------

const RATING_RANK: Record<Rating, number> = { poor: 0, fair: 1, good: 2 };
const worseOf = (ratings: readonly Rating[]): Rating => ratings.reduce<Rating>((worst, rating) => (RATING_RANK[rating] < RATING_RANK[worst] ? rating : worst), 'good');

/** Ratings of a glue on the sides that carry a known material (components and unset materials do not count). */
function glueRatings(infos: readonly SideInfo[], glue: GlueId): Rating[] {
  return infos.filter(info => info.kind !== 'component' && info.material !== null).map(info => MATERIALS[info.material!].glue[glue]);
}

/**
 * Sample points that cover a boss cylinder: rings at 90 % of its radius plus the axis, at
 * steps of at most 0.5 mm along it. `matrix` takes part-local points into the object's model frame.
 */
function bossSamples(feature: JointFeature, matrix: THREE.Matrix4): THREE.Vector3[] {
  const start = new THREE.Vector3(feature.centre.x, feature.centre.y, feature.centre.z).applyMatrix4(matrix);
  const axis = new THREE.Vector3(feature.axis.x, feature.axis.y, feature.axis.z).transformDirection(matrix);
  const helper = Math.abs(axis.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(axis, helper).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();
  const radius = feature.diameter / 2;
  const steps = Math.max(3, Math.ceil(feature.depth / 0.0005));
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < steps; i++) {
    const centre = start.clone().addScaledVector(axis, ((i + 0.5) / steps) * feature.depth);
    points.push(centre);
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * 2 * Math.PI;
      points.push(centre.clone().addScaledVector(u, Math.cos(angle) * radius * 0.9).addScaledVector(v, Math.sin(angle) * radius * 0.9));
    }
  }
  return points;
}

/** Other parts of the same object whose box contains part of the boss. */
function bossCollisions(ws: Workspace, feature: JointFeature): Part[] {
  const object = findObject(ws, feature.objectId);
  if (!object) return [];
  const matrix = worldMatrices(object.model).get(feature.partId);
  if (!matrix) return [];
  const samples = bossSamples(feature, matrix);
  const boxes = partBoxes(object.model);
  return object.model.parts.filter(part => {
    if (part.id === feature.partId) return false;
    const box = boxes.get(part.id)!.clone().expandByScalar(-1e-6);
    return !box.isEmpty() && samples.some(point => box.containsPoint(point));
  });
}

const trimNumber = (value: number) => String(Number(value.toFixed(3)));

/**
 * Findings for every joint, sorted error, warning, info, then by code and message,
 * so the card and the agent see a stable order. Every joint has an entry (maybe empty).
 */
export function checkJoints(ws: Workspace, profile: PrinterProfile, features: FeatureSet = jointFeatures(ws, profile)): Map<string, Finding[]> {
  const result = new Map<string, Finding[]>();
  for (const joint of ws.joints) {
    const set = features.joints.get(joint.id);
    const found = new Map<string, Finding>();
    const add = (code: FindingCode, partial: Partial<FindingParams> = {}) => {
      const params: FindingParams = { ...NO_PARAMS, ...partial };
      const text = findingText({ code, params }, 'zh-TW');
      const key = `${code}|${text}`;
      if (!found.has(key)) found.set(key, { jointId: joint.id, severity: FINDING_SEVERITY[code], code, params, message: text });
    };
    const a = sideInfo(ws, joint.a, 'a');
    const b = sideInfo(ws, joint.b, 'b');
    const sides = { a, b };
    for (const problem of set?.problems ?? []) {
      const problemDraft = problemFinding(sides, joint, problem);
      add(problemDraft.code, problemDraft.params);
    }
    if (!set || !a || !b || set.problems.some(problem => problem.code === 'NO_FACE')) {
      if (!set || !a || !b) add('NO_FACE');
      result.set(joint.id, sortFindings([...found.values()]));
      continue;
    }

    const infos = [a, b];
    const crossObject = joint.a.objectId !== joint.b.objectId;
    const method = joint.method;
    const printed = infos.filter(info => info.kind === 'printed');

    if (method.kind === 'glue') {
      if (method.glue === 'solvent') {
        if (!infos.every(info => info.kind !== 'component' && info.material !== null && MATERIALS[info.material].solvent === 'abs')) add('SOLVENT_NOT_ABS');
      } else {
        const poor = new Set(infos.filter(info => info.kind !== 'component' && info.material !== null && MATERIALS[info.material].glue[method.glue] === 'poor').map(info => info.material!));
        for (const material of poor) add('GLUE_POOR', { material, glue: method.glue });
      }
      const metal = infos.some(info => info.kind === 'metal');
      if (metal && printed.length > 0) add('METAL_GLUE');
    }
    if (method.kind === 'screw-insert') {
      const insertSide = method.insertSide === 'a' ? a : b;
      if (insertSide.kind === 'printed' && insertSide.material !== null && !MATERIALS[insertSide.material].inserts) {
        add('INSERT_UNSUITABLE', { material: insertSide.material });
      }
    }

    if (printed.some(info => info.material === null)) add('NO_MATERIAL');
    if (crossObject && a.kind !== 'component' && b.kind !== 'component' && a.material !== null && a.material === b.material) add('SAME_MATERIAL');
    if (printed.some(info => info.material === 'resin')) add('RESIN_PROFILE');

    const list = set.features;
    if (profile.petgExtra > 0 && list.some(feature => feature.fit !== 'none' && feature.made === 'printed' && findObject(ws, feature.objectId)?.material === 'petg')) {
      add('PETG_EXTRA', { n: Number(trimNumber(profile.petgExtra)) });
    }
    if (list.some(feature => feature.made === 'machined')) add('MACHINED');
    if (list.some(feature => feature.kind === 'boss')) add('BOSS_ADDED');
    if (method.kind === 'screw-insert' && list.some(feature => feature.side === method.insertSide && feature.through && (feature.kind === 'clearance-hole' || feature.kind === 'tapped-hole'))) {
      add('THROUGH_HOLE');
    }
    for (const boss of list.filter(feature => feature.kind === 'boss')) {
      const owner = boss.side === 'a' ? a : b;
      const object = owner.object;
      for (const part of bossCollisions(ws, boss)) {
        add('BOSS_COLLIDES', { part: crossObject ? `${object.model.name}・${part.name}` : part.name });
      }
    }
    result.set(joint.id, sortFindings([...found.values()]));
  }
  return result;
}

function sortFindings(findings: Finding[]): Finding[] {
  return findings.sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity]
    || (x.code < y.code ? -1 : x.code > y.code ? 1 : 0)
    || (x.message < y.message ? -1 : x.message > y.message ? 1 : 0));
}

// ---------------------------------------------------------------------------
// 6.2 Recommendations
// ---------------------------------------------------------------------------

/** Keys of the recommendation reasons that are plain text in the joint table. */
type TextReasonKey = Exclude<keyof (typeof JOINT_TEXT)['zh-TW']['reasons'], 'insertUnsuitable'>;

/**
 * One reason of a recommendation: a reason key of the joint table, an unsuitable insert material, or
 * a finding (for example `METAL_GLUE`). `reasonText` renders it; the recommendation also keeps the
 * Traditional Chinese strings in `reasons`.
 */
export type Reason =
  | { code: TextReasonKey }
  | { code: 'insertUnsuitable'; material: MaterialId }
  | { code: 'finding'; finding: FindingCode; params: FindingParams };

/** The text of one recommendation reason in one language (english-ui R55). */
export function reasonText(reason: Reason, lang: Lang): string {
  switch (reason.code) {
    case 'insertUnsuitable': return JOINT_TEXT[lang].reasons.insertUnsuitable({ material: materialLabel(reason.material, lang) });
    case 'finding': return findingText({ code: reason.finding, params: reason.params }, lang);
    default: return JOINT_TEXT[lang].reasons[reason.code];
  }
}

export interface Recommendation { method: JointMethod; ok: boolean; reasons: string[]; reasonCodes: Reason[] }

type Kind = JointMethod['kind'];
type Load = NonNullable<JointNeeds['load']>;
type Disassembly = NonNullable<JointNeeds['disassembly']>;

/** Order of the method kinds by needs (design 6.2, step 2). */
export const NEEDS_ORDER: Record<Disassembly, Record<Load, readonly Kind[]>> = {
  often: {
    light: ['magnet', 'screw-insert', 'pin', 'glue'],
    medium: ['screw-insert', 'magnet', 'pin', 'glue'],
    heavy: ['screw-insert', 'magnet', 'pin', 'glue'],
  },
  sometimes: {
    light: ['magnet', 'screw-insert', 'pin', 'glue'],
    medium: ['screw-insert', 'pin', 'magnet', 'glue'],
    heavy: ['screw-insert', 'pin', 'magnet', 'glue'],
  },
  never: {
    light: ['glue', 'pin', 'screw-insert', 'magnet'],
    medium: ['glue', 'pin', 'screw-insert', 'magnet'],
    heavy: ['screw-insert', 'glue', 'pin', 'magnet'],
  },
};

const ASSUMED_LOAD: Load = 'medium';
const ASSUMED_DISASSEMBLY: Disassembly = 'sometimes';

const ASSUMPTION_REASON: Record<'both' | 'load' | 'disassembly', TextReasonKey> = {
  both: 'assumedBoth',
  load: 'assumedLoad',
  disassembly: 'assumedDisassembly',
};

const KIND_REASON: Record<Kind, TextReasonKey> = {
  'screw-insert': 'kindScrewInsert',
  magnet: 'kindMagnet',
  pin: 'kindPin',
  glue: 'kindGlue',
};

/** Screw variants in order: size and count (design 6.2, step 1). */
const SCREW_VARIANTS: ReadonlyArray<{ size: 'M2' | 'M3'; count: number }> = [
  { size: 'M3', count: 2 }, { size: 'M3', count: 1 }, { size: 'M2', count: 2 }, { size: 'M2', count: 1 },
];
const MAGNET_ORDER = ['d10x3', 'd10x2', 'd8x3', 'd6x3', 'd6x2'] as const;
const PIN_ORDER = ['d4', 'd3', 'd2'] as const;

const CANDIDATE_ID = '__candidate__';
const CANDIDATE_TIME = '2000-01-01T00:00:00.000Z';

const fromFinding = (found: FindingDraft): Reason => ({ code: 'finding', finding: found.code, params: found.params });

/**
 * One recommendation per method kind, best first (requirement 41). A kind is `ok` when one of its
 * variants has no error from the feature rules (a joint whose faces are apart still counts: placement
 * is not a method problem). `excludeJointId` leaves one joint out of the overlap test, for a joint that is being re-planned.
 * `needs` unknown assume medium load and occasional disassembly, and say so in every first reason.
 */
export function recommendFor(
  ws: Workspace, sides: { a: JointSide; b: JointSide }, needs: JointNeeds, profile: PrinterProfile, excludeJointId?: string,
): Recommendation[] {
  const load = needs.load ?? ASSUMED_LOAD;
  const disassembly = needs.disassembly ?? ASSUMED_DISASSEMBLY;
  const assumption = needs.load === null && needs.disassembly === null ? ASSUMPTION_REASON.both
    : needs.load === null ? ASSUMPTION_REASON.load : needs.disassembly === null ? ASSUMPTION_REASON.disassembly : null;
  const lead: Reason[] = assumption ? [{ code: assumption }] : [];
  const order = NEEDS_ORDER[disassembly][load];

  const a = sideInfo(ws, sides.a, 'a');
  const b = sideInfo(ws, sides.b, 'b');
  const infos = [a, b].filter((info): info is SideInfo => info !== null);
  const crossObject = sides.a.objectId !== sides.b.objectId;
  const noSides = { a, b };

  const insertSides = (): Array<'a' | 'b'> => {
    const thickness = (info: SideInfo) => partThickness(info.part, info.side.face);
    const byThickness = (list: SideInfo[]) => [...list].sort((x, y) => thickness(y) - thickness(x));
    const takes = (info: SideInfo) => info.material === null || MATERIALS[info.material].inserts;
    return [
      ...byThickness(infos.filter(info => info.kind === 'printed' && takes(info))),
      ...byThickness(infos.filter(info => info.kind === 'metal')),
    ].map(info => info.tag);
  };

  const bothAbs = infos.length === 2 && infos.every(info => info.kind !== 'component' && info.material !== null && MATERIALS[info.material].solvent === 'abs');
  const worstRating = (glue: GlueId) => worseOf(glueRatings(infos, glue));
  const hasMetal = infos.some(info => info.kind === 'metal');
  const metalPlastic = hasMetal && infos.some(info => info.kind === 'printed');
  const glueChoice = (): GlueId => {
    if (bothAbs) return 'solvent';
    const ca = RATING_RANK[worstRating('ca')];
    const epoxy = RATING_RANK[worstRating('epoxy')];
    return epoxy > ca || (epoxy === ca && hasMetal) ? 'epoxy' : 'ca';
  };

  const variants = (kind: Kind): { methods: JointMethod[]; blocked: Reason | null } => {
    switch (kind) {
      case 'screw-insert': {
        const candidates = insertSides();
        if (candidates.length === 0) {
          const unsuitable = infos.find(info => info.kind === 'printed' && info.material !== null && !MATERIALS[info.material].inserts);
          const component = infos.find(info => info.kind === 'component');
          const blocked: Reason = unsuitable ? { code: 'insertUnsuitable', material: unsuitable.material! }
            : component ? fromFinding(draft('COMPONENT_FEATURE', { part: partName(component, crossObject), item: 'insert' })) : fromFinding(draft('NO_FACE'));
          return { methods: [{ kind, size: 'M3', count: 2, insertSide: 'a' }], blocked };
        }
        return {
          methods: SCREW_VARIANTS.flatMap(variant => candidates.map((insertSide): JointMethod => ({ kind, size: variant.size, count: variant.count, insertSide }))),
          blocked: null,
        };
      }
      case 'magnet': return { methods: MAGNET_ORDER.flatMap(id => [2, 1].map((count): JointMethod => ({ kind, magnet: id, count }))), blocked: null };
      case 'pin': {
        const fit = needs.disassembly === 'never' ? 'press-both' : 'press-slide';
        return { methods: PIN_ORDER.flatMap(id => [2, 1].map((count): JointMethod => ({ kind, pin: id, count, fit }))), blocked: null };
      }
      case 'glue': return { methods: [{ kind, glue: glueChoice() }], blocked: null };
    }
  };

  // Joints that share a part with the pair are the only ones a candidate can collide with.
  const partKeys = new Set([`${sides.a.objectId}:${sides.a.partId}`, `${sides.b.objectId}:${sides.b.partId}`]);
  const related = ws.joints.filter(joint => joint.id !== excludeJointId
    && (partKeys.has(`${joint.a.objectId}:${joint.a.partId}`) || partKeys.has(`${joint.b.objectId}:${joint.b.partId}`)));

  /** The first error of a candidate method, as a finding; `null` when the method fits. */
  const firstError = (method: JointMethod): FindingDraft | null => {
    const candidate: Joint = { id: CANDIDATE_ID, a: sides.a, b: sides.b, method, needs, confirmed: false, createdAt: CANDIDATE_TIME };
    const set = jointFeatures({ ...ws, joints: [...related, candidate] }, profile).joints.get(CANDIDATE_ID);
    const problem = set?.problems.find(item => item.code !== 'APART');
    return problem ? problemFinding(noSides, candidate, problem) : null;
  };

  const recommendation = (method: JointMethod, ok: boolean, codes: Reason[]): Recommendation => ({
    method, ok, reasons: codes.map(code => reasonText(code, 'zh-TW')), reasonCodes: codes,
  });

  const evaluate = (kind: Kind): Recommendation => {
    const { methods, blocked } = variants(kind);
    const first = methods[0]!;
    if (!a || !b) return recommendation(first, false, [...lead, fromFinding(draft('NO_FACE'))]);
    if (blocked) return recommendation(first, false, [...lead, blocked]);
    let firstProblem: Reason | null = null;
    for (const method of methods) {
      const problem = firstError(method);
      if (problem === null) return recommendation(method, true, [...lead, ...reasonsFor(method)]);
      firstProblem ??= fromFinding(problem);
    }
    return recommendation(first, false, [...lead, firstProblem!]);
  };

  const reasonsFor = (method: JointMethod): Reason[] => {
    const reasons: Reason[] = [{ code: KIND_REASON[method.kind] }];
    if (method.kind === 'screw-insert') {
      const insertInfo = method.insertSide === 'a' ? a : b;
      if (insertInfo?.kind === 'metal') reasons.push({ code: 'tapped' });
    } else if (method.kind === 'pin' && method.fit === 'press-slide') {
      reasons.push({ code: 'slide' });
    } else if (method.kind === 'glue' && metalPlastic) {
      reasons.push(fromFinding(draft('METAL_GLUE')));
    }
    return reasons;
  };

  const evaluated = new Map<Kind, Recommendation>(order.map(kind => [kind, evaluate(kind)] as const));
  const valid = order.filter(kind => evaluated.get(kind)!.ok);
  const invalid = order.filter(kind => !evaluated.get(kind)!.ok);
  let ranked: Kind[] = [...valid];
  // Metal to plastic: glue goes behind every valid kind.
  if (metalPlastic && ranked.includes('glue')) ranked = [...ranked.filter(kind => kind !== 'glue'), 'glue'];
  // Glue that bonds a side poorly goes behind pins.
  const glue = evaluated.get('glue')!;
  if (glue.ok && glue.method.kind === 'glue' && worstRating(glue.method.glue) === 'poor' && ranked.includes('pin')) {
    const withoutGlue: Kind[] = ranked.filter(kind => kind !== 'glue');
    withoutGlue.splice(withoutGlue.indexOf('pin') + 1, 0, 'glue');
    ranked = withoutGlue;
  }
  return [...ranked, ...invalid].map(kind => evaluated.get(kind)!);
}

/** Recommendations for an existing joint, using its own needs and ignoring itself in the overlap test. */
export function recommendJoint(ws: Workspace, jointId: string, profile: PrinterProfile): Recommendation[] {
  const joint = ws.joints.find(candidate => candidate.id === jointId);
  if (!joint) throw new WorkspaceError('UNKNOWN_JOINT');
  return recommendFor(ws, { a: joint.a, b: joint.b }, joint.needs, profile, joint.id);
}

/** A new joint: the top recommendation as its method, needs unknown, not confirmed (requirement 42). */
export function newJoint(
  ws: Workspace, input: { id: string; createdAt: string; a: JointSide; b: JointSide }, profile: PrinterProfile,
): Joint {
  const needs: JointNeeds = { load: null, disassembly: null };
  const [top] = recommendFor(ws, { a: input.a, b: input.b }, needs, profile);
  return { id: input.id, a: input.a, b: input.b, method: top!.method, needs, confirmed: false, createdAt: input.createdAt };
}
