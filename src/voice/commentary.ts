import { COMMENTARY_MAX_TOKENS } from '../../shared/voice';
import type { Lang } from '../../shared/i18n/lang';
/*
 * Model-facing text only: GPT-Live reads these English lines and speaks a paraphrase of them. Nothing here
 * is shown to the user, so these lines are not in a defineText table (requirement 47). The workbench's own
 * reply, which may be Traditional Chinese, is passed through as it is.
 */
/** Estimated tokens: a character below U+0100 counts 0.25, any other character 1.5 (design section 3). */
export function estimateTokens(text: string): number {
  let total = 0;
  for (const character of text) {
    total += (character.codePointAt(0) ?? 0) < 0x100 ? 0.25 : 1.5;
  }
  return total;
}
/** Sentence ends: ASCII . ! ? and the full-width Chinese stop, exclamation and question marks. */
const SENTENCE_END = /[.!?\u3002\uff01\uff1f]/;
/** Flattens whitespace so a commentary is one plain line. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
/**
 * Cuts `text` to at most maxTokens. The cut goes after the last sentence end that fits; without one, the cut
 * is hard at the limit. Text that already fits is returned unchanged.
 */
export function clipToTokens(text: string, maxTokens: number = COMMENTARY_MAX_TOKENS): string {
  const characters = Array.from(text);
  let total = 0;
  let cut = characters.length;
  for (let index = 0; index < characters.length; index++) {
    total += estimateTokens(characters[index]!);
    if (total > maxTokens) {
      cut = index;
      break;
    }
  }
  if (cut === characters.length) return text;
  for (let index = cut - 1; index >= 0; index--) {
    if (SENTENCE_END.test(characters[index]!)) return characters.slice(0, index + 1).join('').trimEnd();
  }
  return characters.slice(0, cut).join('').trimEnd();
}
/** A reply that is JSON-like is not spoken as it is: it starts with a brace or bracket. */
function looksLikeRawJson(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}
const RESULT_WITHOUT_TEXT = 'The request finished. Tell the user it is done, in one short sentence.';
/** The reply of a finished run (requirement 15). A reply that is empty or looks like raw JSON gives a generic line. */
export function resultCommentary(reply: string): string {
  const body = oneLine(reply);
  if (body === '' || looksLikeRawJson(body)) return clipToTokens(RESULT_WITHOUT_TEXT);
  return clipToTokens(`Result of the user's request: ${body}`);
}
/** A run that failed, with the sanitized message the agent gave (requirement 15). */
export function errorCommentary(message: string): string {
  const body = oneLine(message) || 'the workbench could not run the request';
  return clipToTokens(`The request could not be completed. Tell the user: ${body}`);
}
export function replacedCommentary(): string {
  return 'The request was replaced by a newer one. Do not report on it.';
}
export function cancelledCommentary(): string {
  return 'The user cancelled the request. Do not report a result for it.';
}
export function emptyCommentary(): string {
  return 'No request text was heard. Ask the user to repeat what they want to do.';
}
/** Session-wide context sent when the UI language changes while live (requirement 18). */
export function languageNote(lang: Lang): string {
  return lang === 'en'
    ? 'The workbench is now shown in English. Answer in English unless the user speaks another language.'
    : 'The workbench is now shown in Traditional Chinese. Answer in the language the user speaks.';
}
