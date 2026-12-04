import { boughtRows, machinedRows, type BoughtRow, type MachinedRow } from '../../shared/export-plan';
import type { FeatureSet } from '../../shared/features';
import { colon, joinList } from '../../shared/i18n/format';
import type { Lang } from '../../shared/i18n/lang';
import { materialLabel, type MaterialId } from '../../shared/materials';
import type { PrinterProfile } from '../../shared/printer';
import { jointBom, type BomItem } from '../../shared/kit';
import type { Workspace } from '../../shared/workspace';
import { EXPORT_HEADERS, EXPORT_TEXT } from '../i18n/export';
import type { ExportFinding } from './findings';
import { csvRow, formatCm3, formatSize, mdCell } from './format';

/**
 * The bill of materials (requirements 29 to 34, design 5.2): printed pieces, bought
 * components, machined parts and standard parts, as CSV and as Markdown. Pure code, runs in Node.
 * Every text takes the language as its last parameter (english-ui Task 5); the texts are in `src/i18n/export.ts`.
 */

type Vector = { x: number; y: number; z: number };

/** One unique print piece, as the BOM and the sheet need it (built by `buildPieces` in Task 3). */
export interface PieceInfo {
  /** `P01`. */
  number: string;
  name: string;
  objectId: string;
  objectName: string;
  material: MaterialId | null;
  count: number;
  /** Width, depth and height in the print frame, millimetres. */
  sizeMm: Vector;
  /** Volume of one copy, mm³. */
  volumeMm3: number;
  /** `stl/P01-housing.stl`. */
  file: string;
  /** Names of the parts fused into the piece. */
  partNames: string[];
}

export interface StandardRow extends BomItem {
  /** Step numbers of the joints that use the item, ascending. */
  steps: number[];
  /** A joint that uses the item has an error, so its features were not cut. */
  problem: boolean;
}

export interface Bom {
  pieces: PieceInfo[];
  bought: BoughtRow[];
  machined: MachinedRow[];
  standard: StandardRow[];
  totalVolumeMm3: number;
}

/** The zh-TW values of the notes (the same text as the table's zh-TW side), for tests and the Chinese sheet. */
export const NO_MATERIAL_TEXT = EXPORT_TEXT['zh-TW'].bom.noMaterial;
export const BOUGHT_NOTE = EXPORT_TEXT['zh-TW'].bom.boughtNote;
export const STANDARD_PROBLEM_NOTE = EXPORT_TEXT['zh-TW'].bom.standardProblem;
export const CONCEPT_NOTE = EXPORT_TEXT['zh-TW'].bom.concept;

export const materialText = (material: MaterialId | null, lang: Lang): string =>
  (material === null ? EXPORT_TEXT[lang].bom.noMaterial : materialLabel(material, lang));

/**
 * Collects the BOM. `standard` is `jointBom` unchanged, with the steps of the joints that use
 * each item and a `problem` flag when one of them is in `skipped` (requirement 32). `scoped` is
 * the scoped workspace; `pieces` come from `buildPieces`.
 */
export function buildBom(
  scoped: Workspace, profile: PrinterProfile, pieces: readonly PieceInfo[], features: FeatureSet,
  skipped: ReadonlySet<string>, steps: ReadonlyMap<string, number>, lang: Lang,
): Bom {
  const standard = jointBom(scoped, profile, lang, features).map<StandardRow>(item => ({
    ...item,
    steps: item.jointIds.flatMap(id => steps.get(id) ?? []).sort((x, y) => x - y),
    problem: item.jointIds.some(id => skipped.has(id)),
  }));
  return {
    pieces: [...pieces],
    bought: boughtRows(scoped),
    machined: machinedRows(scoped, features, lang),
    standard,
    totalVolumeMm3: pieces.reduce((sum, piece) => sum + piece.volumeMm3 * piece.count, 0),
  };
}

/**
 * `bom.csv` (requirement 33): a byte-order mark, a header row and one row per entry, CRLF line
 * ends. `csvField` quotes fields and keeps spreadsheets from reading names as formulas.
 */
export function bomCsv(bom: Bom, lang: Lang): string {
  const text = EXPORT_TEXT[lang].bom;
  const blank = '';
  let out = '\uFEFF' + csvRow(Object.values(EXPORT_HEADERS[lang].csvHeader));
  for (const piece of bom.pieces) {
    out += csvRow([
      text.category.printed, piece.number, piece.name, piece.objectName, materialText(piece.material, lang), formatSize(piece.sizeMm),
      String(piece.count), formatCm3(piece.volumeMm3), piece.file, joinList(lang, piece.partNames), blank, blank,
    ]);
  }
  for (const row of bom.bought) {
    out += csvRow([text.category.bought, blank, row.name, joinList(lang, row.objectNames), blank, formatSize(row.sizeMm), String(row.count), blank, blank, blank, blank, text.boughtNote]);
  }
  for (const row of bom.machined) {
    out += csvRow([
      text.category.machined, blank, row.name, row.objectName, materialLabel(row.material, lang), formatSize(row.sizeMm), '1', blank, blank, blank, blank,
      joinList(lang, row.features),
    ]);
  }
  for (const row of bom.standard) {
    out += csvRow([
      text.category.standard, blank, row.label, blank, blank, blank, String(row.quantity), blank, blank, blank, joinList(lang, row.steps.map(String)),
      row.problem ? text.standardProblem : blank,
    ]);
  }
  return out;
}

const table = (headers: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  `| ${headers.map(mdCell).join(' | ')} |`,
  `| ${headers.map(() => '---').join(' | ')} |`,
  ...rows.map(row => `| ${row.map(mdCell).join(' | ')} |`),
  '',
];

/**
 * `bom.md` (requirement 34): title, date, the concept note, one table per category (an empty
 * category is left out), the total printed volume and the problems. Each table lists the
 * columns of `bom.csv` that its category uses. Every cell goes through `mdCell`.
 */
export function bomMarkdown(bom: Bom, findings: readonly ExportFinding[], meta: { title: string; date: string }, lang: Lang): string {
  const text = EXPORT_TEXT[lang].bom;
  const lines: string[] = [text.mdTitle, '', mdCell(meta.title), '', text.mdDate({ date: mdCell(meta.date) }), '', `> ${text.concept}`, ''];
  if (bom.pieces.length > 0) {
    lines.push(text.mdHeading.printed, '');
    lines.push(...table(
      Object.values(EXPORT_HEADERS[lang].mdPrinted),
      bom.pieces.map(piece => [
        piece.number, piece.name, piece.objectName, materialText(piece.material, lang), formatSize(piece.sizeMm), String(piece.count),
        formatCm3(piece.volumeMm3), piece.file, joinList(lang, piece.partNames),
      ]),
    ));
    lines.push(text.mdTotal({ cm3: formatCm3(bom.totalVolumeMm3) }), '');
  }
  if (bom.bought.length > 0) {
    lines.push(text.mdHeading.bought, '');
    lines.push(...table(
      Object.values(EXPORT_HEADERS[lang].mdBought),
      bom.bought.map(row => [row.name, joinList(lang, row.objectNames), formatSize(row.sizeMm), String(row.count), text.boughtNote]),
    ));
  }
  if (bom.machined.length > 0) {
    lines.push(text.mdHeading.machined, '');
    lines.push(...table(
      Object.values(EXPORT_HEADERS[lang].mdMachined),
      bom.machined.map(row => [row.name, row.objectName, materialLabel(row.material, lang), formatSize(row.sizeMm), joinList(lang, row.features)]),
    ));
  }
  if (bom.standard.length > 0) {
    lines.push(text.mdHeading.standard, '');
    lines.push(...table(
      Object.values(EXPORT_HEADERS[lang].mdStandard),
      bom.standard.map(row => [row.label, String(row.quantity), joinList(lang, row.steps.map(String)), row.problem ? text.standardProblem : '']),
    ));
  }
  lines.push(text.mdHeading.problems, '');
  const problems = findings.filter(finding => finding.severity !== 'info');
  if (problems.length === 0) lines.push(text.noIssues);
  for (const finding of problems) lines.push(`- ${text.severity[finding.severity]}${colon(lang)}${mdCell(finding.message)}`);
  const infos = findings.length - problems.length;
  if (infos > 0) lines.push('', text.moreNotes({ n: infos }));
  lines.push('');
  return lines.join('\n');
}
