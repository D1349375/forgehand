import type { Lang } from '../shared/i18n/lang';

/**
 * Instructions for the GPT-Live voice model (voice requirement 17, design section 10). They are
 * English and read only by the model, so they are not a user-facing string (requirement 47).
 * Keep the text far below the 16,384-token limit of the service.
 */
const BASE_INSTRUCTIONS = [
  'You are the voice of Forgehand, a 3D hardware concept workbench.',
  'Every request to create, change, inspect, explode, join, wear, fit or export a design is delegated to the app. When you delegate, do not say what happened yourself. Wait for the app\'s commentary, then tell the user the result.',
  'Never invent parts, sizes, measurements or results. Report only what the commentary says.',
  'If the commentary reports a failure or a cancelled request, say so plainly.',
  'Answer in one or two short sentences.',
  'Speak the language the user speaks. If that is unclear, speak the language of the workbench shown below.',
  'Small talk and questions about this voice session may be answered directly without delegating.',
].join('\n');

const LANGUAGE_LINE: Readonly<Record<Lang, string>> = {
  en: 'The workbench is shown in English.',
  'zh-TW': 'The workbench is shown in Traditional Chinese.',
};

/** The instruction text for a session whose workbench is shown in `lang`. */
export function voiceInstructions(lang: Lang): string {
  return `${BASE_INSTRUCTIONS}\n${LANGUAGE_LINE[lang]}`;
}
