import type { JointToolDetail } from '../../shared/agent';
import { featuresForJoint, type JointDerived } from '../../shared/features';
import { faceLabel, type Joint, type JointMethod, type JointSide } from '../../shared/joint';
import { checkJoints, findingText, recommendJoint, reasonText } from '../../shared/joint-rules';
import { JOINT_TEXT } from '../../shared/i18n/joints';
import type { Lang } from '../../shared/i18n/lang';
import { methodLabel } from '../../shared/export-plan';
import { quote } from '../../shared/i18n/format';
import { DEFAULT_PRINTER_PROFILE, type PrinterProfile } from '../../shared/printer';
import { MAGNETS, PINS } from '../../shared/standard-parts';
import type { Workspace } from '../../shared/workspace';
import type { AgentWorkingState } from '../agent-tools';
import { TOOL_TEXT } from '../i18n/tools';

/**
 * Helpers of the joint tools and of the per-round snapshot: texts, the printer profile of a run and the
 * detail create_joint and update_joint return. No tool is registered here, so any tool file may import it.
 * Every text takes the language as its last parameter (english-ui R54).
 */

/** The printer profile of a run: the one the request carried, else the defaults. */
export const printerOf = (state: AgentWorkingState): PrinterProfile => state.printer ?? DEFAULT_PRINTER_PROFILE;

/** A method with its parameters in one phrase, for example 熱壓螺母＋螺絲 M3×2，螺母在 A 側. The name is the shared method label. */
export function methodText(method: JointMethod, lang: Lang): string {
  const name = methodLabel(method.kind, lang);
  const text = TOOL_TEXT[lang].joint;
  switch (method.kind) {
    case 'screw-insert': return text.method.screw({ name, size: method.size, count: method.count, side: method.insertSide === 'a' ? 'A' : 'B' });
    case 'magnet': return `${name} ${MAGNETS[method.magnet].diameterMm}×${MAGNETS[method.magnet].thicknessMm} mm ×${method.count}`;
    case 'pin': return text.method.pin({ name, diameter: PINS[method.pin].diameterMm, count: method.count,
      fit: method.fit === 'press-both' ? text.pinFit.both : text.pinFit.one });
    case 'glue': return text.method.glue({ name, glue: JOINT_TEXT[lang].glues[method.glue] });
  }
}

/** 「物件」零件（面） for one side of a joint. */
export function sideText(ws: Workspace, side: JointSide, lang: Lang): string {
  const object = ws.objects.find(candidate => candidate.id === side.objectId);
  const part = object?.model.parts.find(candidate => candidate.id === side.partId);
  return TOOL_TEXT[lang].joint.side({
    object: quote(lang, object?.model.name ?? side.objectId),
    part: part?.name ?? side.partId,
    face: faceLabel(side.face, lang),
  });
}

const clip = (text: string, max = 300) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The derived numbers of a joint in one line. */
function derivedText(method: JointMethod, derived: JointDerived, lang: Lang): string {
  const text = TOOL_TEXT[lang].joint;
  const positions = text.positions({ n: derived.positions });
  switch (method.kind) {
    case 'screw-insert':
      return derived.screwLengthMm === null
        ? text.derived.screwNoLength({ size: method.size })
        : text.derived.screwLength({ size: method.size, length: derived.screwLengthMm, positions });
    case 'magnet': return text.derived.magnet({ count: 2 * derived.positions, positions });
    case 'pin':
      return derived.pinLengthMm === null
        ? text.derived.pinNoLength({ diameter: PINS[method.pin].diameterMm })
        : text.derived.pinLength({ diameter: PINS[method.pin].diameterMm, length: derived.pinLengthMm, positions });
    case 'glue': return text.derived.glue({ area: Math.round(derived.contactAreaMm2) });
  }
}

/**
 * What `create_joint` and `update_joint` return: the joint, the recommendation of the rules for
 * its needs, the findings of the checks and its derived numbers, all computed on `ws` (the workspace after the change).
 * The reasons and findings are rendered in `lang`.
 */
export function jointDetail(ws: Workspace, joint: Joint, printer: PrinterProfile, lang: Lang): JointToolDetail {
  return {
    jointId: joint.id,
    joint,
    recommendation: recommendJoint(ws, joint.id, printer).slice(0, 4).map(item => ({
      method: item.method, ok: item.ok, reasons: item.reasonCodes.slice(0, 8).map(reason => clip(reasonText(reason, lang))),
    })),
    findings: (checkJoints(ws, printer).get(joint.id) ?? []).slice(0, 20).map(finding => ({
      severity: finding.severity, code: finding.code, message: clip(findingText(finding, lang)),
    })),
    derived: clip(derivedText(joint.method, featuresForJoint(ws, joint, printer).derived, lang)),
  };
}
