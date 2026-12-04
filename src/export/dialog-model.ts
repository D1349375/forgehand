import { assemblyOf } from '../../shared/assembly';
import { scopeWorkspace, type ExportScope } from '../../shared/export-plan';
import type { Lang } from '../../shared/i18n/lang';
import type { Joint } from '../../shared/joint';
import type { PrinterProfile } from '../../shared/printer';
import type { SceneObject, Workspace } from '../../shared/workspace';
import { EXPORT_TEXT } from '../i18n/export';
import type { ExportFinding } from './findings';
import { formatCm3 } from './format';
import type { PreparedKit } from './prepare';
/**
 * The decisions of the export dialog that need no DOM (requirements 1, 2, 15, 18, 21 and 22,
 * design 7.2): which scope to offer, when a prepared kit is stale, the file rows, the banner and
 * the summary text. Pure code, runs in Node. The texts are in the language passed in (english-ui Task 5).
 */
/** Requirement 1: the default scope is the whole workspace. */
export function defaultScope(_ws: Workspace): ExportScope {
  return { scope: 'workspace', objectId: null };
}
/** Requirement 1: the scope choice is hidden when the active object's assembly already is the whole workspace. */
export function scopeChoiceVisible(ws: Workspace): boolean {
  const activeId = ws.activeObjectId;
  if (ws.objects.length < 2 || activeId === null) return false;
  return assemblyOf(ws, activeId).length < ws.objects.length;
}
/**
 * Everything a kit is built from. The workspace store hands out new references only for objects
 * that changed, so reference equality on the scoped objects and on the joints notices every
 * change that matters and ignores selection, explode and activation. The language is part of it:
 * a switch of language prepares the kit again (english-ui R31).
 */
export interface SnapshotKey {
  objects: readonly SceneObject[];
  joints: readonly Joint[];
  profile: PrinterProfile;
  scope: ExportScope;
  lang: Lang;
}
/** Throws what `scopeWorkspace` throws (an empty workspace, an unknown object): the dialog closes then. */
export function snapshotKey(ws: Workspace, scope: ExportScope, profile: PrinterProfile, lang: Lang): SnapshotKey {
  const scoped = scopeWorkspace(ws, scope);
  return { objects: scoped.objects, joints: scoped.joints, profile, scope, lang };
}
const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((item, index) => item === b[index]);
const sameProfile = (a: PrinterProfile, b: PrinterProfile): boolean =>
  (Object.keys(a) as Array<keyof PrinterProfile>).every(key => a[key] === b[key])
  && Object.keys(a).length === Object.keys(b).length;
/** Element-wise reference equality of objects and joints, the scope, the language, and the profile by value. */
export function sameSnapshot(a: SnapshotKey, b: SnapshotKey): boolean {
  return a.scope.scope === b.scope.scope && a.scope.objectId === b.scope.objectId && a.lang === b.lang
    && sameProfile(a.profile, b.profile) && sameList(a.objects, b.objects) && sameList(a.joints, b.joints);
}
export interface FileRow {
  path: string;
  bytes: number;
  /** The accessible name of the file's download button. */
  label: string;
}
export function fileRows(kit: PreparedKit, lang: Lang): FileRow[] {
  return kit.files.map(file => ({ path: file.path, bytes: file.bytes.length, label: EXPORT_TEXT[lang].model.fileDownload({ path: file.path }) }));
}
/** Requirement 18: errors and warnings are counted; info lines are not problems. */
export function problemBanner(findings: readonly ExportFinding[], lang: Lang): string | null {
  const count = findings.filter(finding => finding.severity !== 'info').length;
  return count > 0 ? EXPORT_TEXT[lang].model.problems({ n: count }) : null;
}
/** Requirements 15 and 22. */
export function summaryLines(kit: PreparedKit, lang: Lang): string[] {
  const { summary } = kit;
  const text = EXPORT_TEXT[lang].model;
  const others = text.others({ bought: summary.bought, machined: summary.machined, standard: summary.standard });
  if (summary.pieces === 0) return [text.noPieces, others];
  return [text.summary({ pieces: summary.pieces, copies: summary.copies, others, cm3: formatCm3(summary.totalVolumeMm3) })];
}
/** `1.5 KB`; the size of one kit file as the dialog lists it. */
export function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}
