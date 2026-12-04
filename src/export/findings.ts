import { classifyPart, jointLabel, jointSideNames, methodLabel } from '../../shared/export-plan';
import { colon } from '../../shared/i18n/format';
import type { Lang } from '../../shared/i18n/lang';
import { findingText, type Finding, type FindingCode, type Severity } from '../../shared/joint-rules';
import type { Workspace } from '../../shared/workspace';
import { EXPORT_TEXT } from '../i18n/export';

/**
 * The findings of an export (requirements 16 to 19, design 5.1): the joint checks of every
 * joint in scope plus the export's own table. Messages are rendered in the language of the kit
 * (english-ui Task 5); the texts are in `src/i18n/export.ts`. Pure code, runs in Node.
 */

export type ExportFindingCode =
  | 'PIECE_FAILED' | 'FEATURES_SKIPPED' | 'JOINT_UNCONFIRMED' | 'JOINT_FUSED' | 'JOINT_OVERLAP'
  | 'COMPONENT_BLOCKED' | 'COMPONENT_SEALED' | 'LOOSE_PIECE' | 'TOO_LARGE' | 'BOUGHT' | 'MACHINED' | 'FUSED';

export interface ExportFinding {
  severity: Severity;
  /** The joint rules' codes come through unchanged. */
  code: ExportFindingCode | FindingCode;
  source: 'joint' | 'export';
  message: string;
  jointId: string | null;
  /** Step number of the joint, when it has one. */
  step: number | null;
  /** Piece number such as `P01`, when the finding is about a piece. */
  piece: string | null;
}

type Params = Record<string, string | number>;

export const EXPORT_SEVERITY: Record<ExportFindingCode, Severity> = {
  PIECE_FAILED: 'error',
  FEATURES_SKIPPED: 'warning',
  JOINT_UNCONFIRMED: 'warning',
  JOINT_FUSED: 'warning',
  JOINT_OVERLAP: 'warning',
  COMPONENT_BLOCKED: 'warning',
  COMPONENT_SEALED: 'warning',
  LOOSE_PIECE: 'warning',
  TOO_LARGE: 'warning',
  BOUGHT: 'info',
  MACHINED: 'info',
  FUSED: 'info',
};

/** The zh-TW messages of requirement 16 (the same text as the table's zh-TW side). */
export const EXPORT_MESSAGES = Object.fromEntries(
  Object.keys(EXPORT_SEVERITY).map(code => [code, EXPORT_TEXT['zh-TW'].finding[code as ExportFindingCode]]),
) as Record<ExportFindingCode, (p: Params) => string>;

/**
 * The message of an export finding in one language. Parameters: `piece` (a piece's name), `a` and `b` (the names of a
 * joint's two parts), `method`, `part` and `n`.
 */
export function exportMessage(code: ExportFindingCode, params: Params, lang: Lang): string {
  return EXPORT_TEXT[lang].finding[code](params);
}

/**
 * `checkJoints` output as export findings, in joint order. Each message starts with the step number
 * (「步驟 n：」 in zh-TW) so the reader knows which joint is meant, or with the joint's label when it has no step.
 */
export function jointFindings(ws: Workspace, findings: ReadonlyMap<string, readonly Finding[]>, steps: ReadonlyMap<string, number>, lang: Lang): ExportFinding[] {
  const list: ExportFinding[] = [];
  for (const joint of ws.joints) {
    const step = steps.get(joint.id) ?? null;
    const prefix = step !== null ? EXPORT_TEXT[lang].finding.stepPrefix({ n: step }) : `${jointLabel(ws, joint, lang)}${colon(lang)}`;
    for (const finding of findings.get(joint.id) ?? []) {
      list.push({
        severity: finding.severity, code: finding.code, source: 'joint', message: `${prefix}${lang === 'zh-TW' ? finding.message : findingText(finding, lang)}`,
        jointId: joint.id, step, piece: null,
      });
    }
  }
  return list;
}

/** `JOINT_UNCONFIRMED` for every joint the user has not confirmed. */
export function unconfirmedFindings(ws: Workspace, steps: ReadonlyMap<string, number>, lang: Lang): ExportFinding[] {
  return ws.joints.filter(joint => !joint.confirmed).map(joint => {
    const { a, b } = jointSideNames(ws, joint, lang);
    return {
      severity: EXPORT_SEVERITY.JOINT_UNCONFIRMED, code: 'JOINT_UNCONFIRMED', source: 'export',
      message: exportMessage('JOINT_UNCONFIRMED', { a, b, method: methodLabel(joint.method.kind, lang) }, lang),
      jointId: joint.id, step: steps.get(joint.id) ?? null, piece: null,
    };
  });
}

/**
 * `BOUGHT` and `MACHINED` for every part that gets no print file. With more than one object in
 * scope the part name is qualified with its object's name, so two identical names stay apart.
 */
export function classFindings(ws: Workspace, lang: Lang): ExportFinding[] {
  const list: ExportFinding[] = [];
  const qualify = ws.objects.length > 1;
  for (const object of ws.objects) {
    for (const part of object.model.parts) {
      const kind = classifyPart(object, part);
      if (kind === 'printed') continue;
      const code = kind === 'bought' ? 'BOUGHT' : 'MACHINED';
      const name = qualify ? EXPORT_TEXT[lang].finding.qualifiedPart({ object: object.model.name, part: part.name }) : part.name;
      list.push({
        severity: EXPORT_SEVERITY[code], code, source: 'export',
        message: exportMessage(code, { part: name }, lang),
        jointId: null, step: null, piece: null,
      });
    }
  }
  return list;
}

/** Joints whose features are not cut: every joint with an error finding (requirement 9). */
export function featuresSkippedJoints(findings: ReadonlyMap<string, readonly Finding[]>): Set<string> {
  const skipped = new Set<string>();
  for (const [jointId, list] of findings) if (list.some(finding => finding.severity === 'error')) skipped.add(jointId);
  return skipped;
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

const compare = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
/** Numbers ascending, `null` last. */
const compareStep = (x: number | null, y: number | null) => (x === y ? 0 : x === null ? 1 : y === null ? -1 : x - y);
const comparePiece = (x: string | null, y: string | null) => (x === y ? 0 : x === null ? 1 : y === null ? -1 : compare(x, y));

/**
 * Severity (error, warning, info), then code, then step, then piece number, `null` last
 * (requirement 18). The message is the last tie-break, so the order never depends on input order.
 */
export function sortFindings(list: readonly ExportFinding[]): ExportFinding[] {
  return [...list].sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity]
    || compare(x.code, y.code)
    || compareStep(x.step, y.step)
    || comparePiece(x.piece, y.piece)
    || compare(x.message, y.message));
}
