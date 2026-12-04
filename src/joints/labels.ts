import type { Finding, Severity } from '../../shared/joint-rules';
import { findingText } from '../../shared/joint-rules';
import type { JointMethod, JointNeeds } from '../../shared/joint';
import { methodLabel } from '../../shared/export-plan';
import { paren } from '../../shared/i18n/format';
import { JOINT_TEXT } from '../../shared/i18n/joints';
import type { Lang } from '../../shared/i18n/lang';
import { MATERIALS, materialLabel, type MaterialId } from '../../shared/materials';
import { GLUES, MAGNETS, PINS, type GlueId, type MagnetId, type PinId, type Thread } from '../../shared/standard-parts';
import { JOINT_UI_TEXT } from '../i18n/joints';
/**
 * The joint UI's labels in both languages (assembly-joints design 8.1 and 8.4, english-ui design 7.2). Pure functions with the
 * language as their last parameter; the texts are in `src/i18n/joints.ts`. Method names come from the shared `methodLabel`, glue
 * names from `shared/i18n/joints.ts`, materials from `materialLabel` and findings from `findingText`.
 * The constants at the end (`METHOD_LABELS`, `MATERIAL_OPTIONS`, `JOINT_STATE_LABELS`) hold the zh-TW values for tests and fixtures.
 */
type Kind = JointMethod['kind'];
type Load = NonNullable<JointNeeds['load']>;
type Disassembly = NonNullable<JointNeeds['disassembly']>;
export type JointState = 'pending' | 'confirmed' | 'problem';
export type PinFit = 'press-both' | 'press-slide';
// ---------------------------------------------------------------------------
// Materials (requirement 10)
// ---------------------------------------------------------------------------
/** The 材料 select: not set (empty value) and the eight materials in table order. */
export const materialOptions = (lang: Lang): ReadonlyArray<{ value: '' | MaterialId; label: string }> => [
  { value: '', label: JOINT_UI_TEXT[lang].notSet },
  ...(Object.keys(MATERIALS) as MaterialId[]).map(id => ({ value: id, label: materialLabel(id, lang) })),
];
// ---------------------------------------------------------------------------
// Methods and their parameters (requirement 54)
// ---------------------------------------------------------------------------
export const METHOD_KIND_ORDER: readonly Kind[] = ['screw-insert', 'magnet', 'pin', 'glue'];
export const THREAD_OPTIONS: readonly Thread[] = ['M2', 'M3'];
export const COUNT_OPTIONS: readonly number[] = [1, 2, 3, 4];
export const magnetLabel = (id: MagnetId): string => `${MAGNETS[id].diameterMm}×${MAGNETS[id].thicknessMm} mm`;
export const pinLabel = (id: PinId): string => `Ø${PINS[id].diameterMm} mm`;
export const glueLabel = (id: GlueId, lang: Lang): string => JOINT_TEXT[lang].glues[id];
export const PIN_FIT_IDS: readonly PinFit[] = ['press-both', 'press-slide'];
export const pinFitLabel = (fit: PinFit, lang: Lang): string => JOINT_UI_TEXT[lang].pinFit[fit === 'press-both' ? 'both' : 'slide'];
/** A short label of a method with its parameters, for the joint list and the recommendation. */
export function methodSummary(method: JointMethod, lang: Lang): string {
  const name = methodLabel(method.kind, lang);
  switch (method.kind) {
    case 'screw-insert': return `${name} ${method.size} ×${method.count}`;
    case 'magnet': return `${name} ${magnetLabel(method.magnet)} ×${method.count}`;
    case 'pin': return `${name} ${pinLabel(method.pin)} ×${method.count}`;
    case 'glue': return `${name}${paren(lang, glueLabel(method.glue, lang))}`;
  }
}
// ---------------------------------------------------------------------------
// Needs (requirement 54)
// ---------------------------------------------------------------------------
export function loadOptions(lang: Lang): ReadonlyArray<{ value: '' | Load; label: string }> {
  const needs = JOINT_UI_TEXT[lang].needs.load;
  return [
    { value: '', label: JOINT_UI_TEXT[lang].notSet }, { value: 'light', label: needs.light }, { value: 'medium', label: needs.medium }, { value: 'heavy', label: needs.heavy },
  ];
}
export function disassemblyOptions(lang: Lang): ReadonlyArray<{ value: '' | Disassembly; label: string }> {
  const needs = JOINT_UI_TEXT[lang].needs.disassembly;
  return [
    { value: '', label: JOINT_UI_TEXT[lang].notSet }, { value: 'never', label: needs.never }, { value: 'sometimes', label: needs.sometimes }, { value: 'often', label: needs.often },
  ];
}
// ---------------------------------------------------------------------------
// States and findings
// ---------------------------------------------------------------------------
const STATE_ICONS: Record<JointState, string> = { pending: '○', confirmed: '✓', problem: '⚠' };
/** The state of a joint in text and icon: the icon never carries the state alone (requirement 51). */
export const jointStateLabel = (state: JointState, lang: Lang): { text: string; icon: string } =>
  ({ text: JOINT_UI_TEXT[lang].state[state], icon: STATE_ICONS[state] });
const SEVERITY_ICONS: Record<Severity, string> = { error: '✕', warning: '⚠', info: 'ⓘ' };
export const severityLabel = (severity: Severity, lang: Lang): { text: string; icon: string } =>
  ({ text: JOINT_UI_TEXT[lang].severity[severity], icon: SEVERITY_ICONS[severity] });
/** A finding in the language of the panel: the icon, the severity and the text from `findingText`. */
export const findingLine = (finding: Finding, lang: Lang): { severity: Severity; icon: string; text: string } =>
  ({ severity: finding.severity, icon: SEVERITY_ICONS[finding.severity], text: findingText(finding, lang) });
// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------
/** `{object name}・{part name}` in zh-TW, with the separator of the language otherwise: the name of one side in the joint list, the notices and the agent instruction. */
export const sideName = (objectName: string, partName: string, lang: Lang): string => `${objectName}${JOINT_UI_TEXT[lang].sideSeparator}${partName}`;
// ---------------------------------------------------------------------------
// Notices (design 8.1) and status lines (design 8.3)
// ---------------------------------------------------------------------------
const noticeText = (lang: Lang) => JOINT_UI_TEXT[lang].notice;
export const JOINT_NOTICES = {
  joined: (a: string, b: string, lang: Lang) => noticeText(lang).joined({ a, b }),
  method: (lang: Lang) => noticeText(lang).method,
  confirmed: (lang: Lang) => noticeText(lang).confirmed,
  removed: (lang: Lang) => noticeText(lang).removed,
  realigned: (lang: Lang) => noticeText(lang).realigned,
  material: (lang: Lang) => noticeText(lang).material,
  /** `others` is the number of other objects that moved with the one the user moved. */
  assemblyMoved: (others: number, lang: Lang) => noticeText(lang).assemblyMoved({ n: others }),
  cascade: (removed: number, lang: Lang) => noticeText(lang).cascade({ n: removed }),
  noFaceOnPart: (lang: Lang) => noticeText(lang).noFaceOnPart,
  previewFailed: (lang: Lang) => noticeText(lang).previewFailed,
  rejected: (lang: Lang) => noticeText(lang).rejected,
  /** A wrong joint id or a stale click: nothing changed. */
  missing: (lang: Lang) => noticeText(lang).missing,
} as const;
/** The status line of the mouse join for each step that shows one. */
export const mouseJoinStatus = (step: 'first' | 'second' | 'preview', lang: Lang): string => JOINT_UI_TEXT[lang].mouseStatus[step];
/** The instruction 請代理建議 sends to the agent (requirement 57). */
export const askAgentText = (a: string, b: string, lang: Lang): string => JOINT_UI_TEXT[lang].askAgent({ a, b });
// ---------------------------------------------------------------------------
// The zh-TW values, for tests and fixtures (same text as the table's zh-TW side)
// ---------------------------------------------------------------------------
export const METHOD_LABELS: Record<Kind, string> = {
  'screw-insert': methodLabel('screw-insert', 'zh-TW'),
  magnet: methodLabel('magnet', 'zh-TW'),
  pin: methodLabel('pin', 'zh-TW'),
  glue: methodLabel('glue', 'zh-TW'),
};
export const MATERIAL_OPTIONS = materialOptions('zh-TW');
export const JOINT_STATE_LABELS: Record<JointState, { text: string; icon: string }> = {
  pending: jointStateLabel('pending', 'zh-TW'),
  confirmed: jointStateLabel('confirmed', 'zh-TW'),
  problem: jointStateLabel('problem', 'zh-TW'),
};
