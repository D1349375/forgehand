import { DEMO_TEXT } from './i18n/demo-bracelet';
import type { Lang } from './i18n/lang';
import { validateModel, type ModelSpec, type Part } from './model';

const part = (values: Partial<Part> & Pick<Part, 'id' | 'name'>): Part => ({
  parentId: null,
  primitive: 'box',
  dimensions: { x: 0.1, y: 0.1, z: 0.1 },
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  color: '#59d9e8',
  role: 'exterior',
  tubeRatio: 0.75,
  ...values,
});

/** Tube ratio of the band: the inner hole is this fraction of the outer size on both axes. */
const BAND_RATIO = 0.9;

/**
 * The hand-written demo bracelet (body-fit design 8.7, decision 14 as amended): a `tube` band whose hole is 62 by 48 mm
 * (about 173 mm around; design 8.7 said 62 by 46, but a hole that thin does not read as loose on a 150 mm wrist), 18 mm wide; a case on its face side (local +z) with a battery and a board inside, and a clasp on
 * the opposite side. It is the second option of the demo selector, so the demo and the manual checks need no model call.
 * Sizes are metres. The model is built from the text of `lang` (Traditional Chinese by default).
 */
export function demoBraceletModel(lang: Lang = 'zh-TW'): ModelSpec {
  const text = DEMO_TEXT[lang].bracelet;
  const outerX = 0.062 / BAND_RATIO;
  const outerZ = 0.048 / BAND_RATIO;
  const caseZ = 0.011;
  return validateModel({
    schemaVersion: '1.0',
    name: text.name,
    summary: text.summary,
    units: 'm',
    assumptions: [text.assumption1, text.assumption2, text.assumption3],
    parts: [
      part({ id: 'band', name: text.band, primitive: 'tube', dimensions: { x: outerX, y: 0.018, z: outerZ }, tubeRatio: BAND_RATIO, color: '#4a5d6e' }),
      part({ id: 'case', name: text.case, parentId: 'band', dimensions: { x: 0.04, y: 0.026, z: caseZ },
        position: { x: 0, y: 0, z: outerZ / 2 + caseZ / 2 }, color: '#6ad7f2' }),
      part({ id: 'battery', name: text.battery, parentId: 'case', dimensions: { x: 0.024, y: 0.016, z: 0.004 },
        position: { x: 0, y: 0, z: 0.0015 }, role: 'interior', color: '#f27562' }),
      part({ id: 'board', name: text.board, parentId: 'case', dimensions: { x: 0.032, y: 0.02, z: 0.002 },
        position: { x: 0, y: 0, z: -0.0035 }, role: 'interior', color: '#5fd5a1' }),
      part({ id: 'clasp', name: text.clasp, parentId: 'band', dimensions: { x: 0.014, y: 0.02, z: 0.006 },
        position: { x: 0, y: 0, z: -(outerZ / 2 + 0.003) }, color: '#a8b3bd' }),
    ],
  });
}

/** The demo bracelet in Traditional Chinese. */
export const demoBracelet: ModelSpec = demoBraceletModel('zh-TW');
