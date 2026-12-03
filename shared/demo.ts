import { validateModel, type ModelSpec, type Part } from './model';
import { DEMO_TEXT } from './i18n/demo';
import type { Lang } from './i18n/lang';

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

/**
 * The demo model in one language (english-ui R37). Part ids and geometry are the same in both languages;
 * only the names, the summary and the assumptions change.
 */
export function demoModelFor(lang: Lang): ModelSpec {
  const text = DEMO_TEXT[lang];
  // Explicitly selected local demonstration data, never a substitute for AI.
  return validateModel({
    schemaVersion: '1.0',
    name: text.name,
    summary: text.summary,
    units: 'm',
    assumptions: [text.assumptionPrototype, text.assumptionHousing, text.assumptionBoard],
    parts: [
      // A 2.0 mm wall: wall = (1 - tubeRatio) * 0.07 / 2.
      part({ id: 'housing', name: text.housing, primitive: 'shell', dimensions: { x: 0.16, y: 0.09, z: 0.07 }, tubeRatio: 1 - (2 * 0.002) / 0.07 }),
      ...[-1, 1].flatMap((side, index) => [
        part({ id: `lens-${index + 1}`, name: text.lensBarrel({ n: index + 1 }), parentId: 'housing', primitive: 'tube',
          dimensions: { x: 0.048, y: 0.05, z: 0.048 }, position: { x: side * 0.04, y: 0.003, z: 0.053 },
          rotation: { x: 90, y: 0, z: 0 }, color: '#80b9d4' }),
        part({ id: `glass-${index + 1}`, name: text.lensGlass({ n: index + 1 }), parentId: 'housing', primitive: 'cylinder',
          dimensions: { x: 0.034, y: 0.004, z: 0.034 }, position: { x: side * 0.04, y: 0.003, z: 0.077 },
          rotation: { x: 90, y: 0, z: 0 }, color: '#6ad7f2' }),
      ]),
      part({ id: 'battery', name: text.battery, parentId: 'housing', dimensions: { x: 0.035, y: 0.068, z: 0.05 },
        position: { x: 0.099, y: -0.005, z: 0 }, color: '#f27562' }),
      part({ id: 'board', name: text.board, parentId: 'housing', dimensions: { x: 0.12, y: 0.004, z: 0.045 },
        position: { x: 0, y: -0.022, z: 0 }, role: 'interior', color: '#5fd5a1' }),
      part({ id: 'support', name: text.support, dimensions: { x: 0.025, y: 0.075, z: 0.025 },
        position: { x: 0, y: -0.0825, z: 0 }, color: '#a1c9d2' }),
      part({ id: 'base', name: text.base, primitive: 'cylinder', dimensions: { x: 0.13, y: 0.012, z: 0.10 },
        position: { x: 0, y: -0.126, z: 0 }, color: '#9fcedc' }),
    ],
  });
}

/** The demo model in Traditional Chinese, as the existing callers and tests use it (english-ui R37). */
export const demoModel: ModelSpec = demoModelFor('zh-TW');
