import { HTML_LANG, type Lang } from '../../shared/i18n/lang';
import { colon, joinList } from '../../shared/i18n/format';
import { materialLabel } from '../../shared/materials';
import { EXPORT_HEADERS, EXPORT_TEXT } from '../i18n/export';
import { materialText, type Bom } from './bom';
import type { ExportFinding } from './findings';
import { base64, formatCm3, formatSize, htmlEscape } from './format';

/**
 * The assembly sheet (requirements 35 to 39, design 5.3): one self-contained HTML file with
 * inline CSS, the exploded image as a `data:` URL, no script and no external resource. Every
 * name in it comes from model output, so every text value goes through `htmlEscape`.
 * The sheet is written in `lang` (`<html lang>` and the headings); the texts are in `src/i18n/export.ts`.
 */

/** The zh-TW values of the sheet's notes (the same text as the table's zh-TW side), for tests. */
export const STEP_PROBLEM_TEXT = EXPORT_TEXT['zh-TW'].sheet.stepProblem;
export const NO_STEPS_TEXT = EXPORT_TEXT['zh-TW'].sheet.noSteps;
export const TOLERANCE_NOTE = EXPORT_TEXT['zh-TW'].sheet.tolerance;

const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

// A4 portrait with 15 mm margins; nothing that has a border or a number is split across pages.
const STYLE = `
@page { size: A4 portrait; margin: 15mm; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 180mm; color: #1f2933; background: #ffffff; font: 11pt/1.55 "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif; }
h1 { margin: 0 0 2mm; font-size: 20pt; }
h2 { margin: 7mm 0 2mm; padding-bottom: 1mm; border-bottom: 1px solid #9aa5b1; font-size: 14pt; break-after: avoid; }
h3 { margin: 4mm 0 1mm; font-size: 11.5pt; break-after: avoid; }
p { margin: 1mm 0; }
.date { color: #52606d; }
img { display: block; max-width: 100%; height: auto; margin: 4mm 0; }
table { width: 100%; border-collapse: collapse; margin: 1mm 0 3mm; }
th, td { border: 1px solid #9aa5b1; padding: 1mm 2mm; text-align: left; vertical-align: top; }
th { background: #e4e7eb; }
tr, li { break-inside: avoid; }
ol, ul { margin: 1mm 0; padding-left: 7mm; }
li { margin: 1.5mm 0; }
.problem { color: #b42318; font-weight: 700; }
.note { color: #52606d; font-size: 10pt; }
`.trim();

const cell = (value: string) => `<td>${htmlEscape(value)}</td>`;
const head = (...names: string[]) => `<tr>${names.map(name => `<th>${htmlEscape(name)}</th>`).join('')}</tr>`;

export interface SheetInput {
  title: string;
  date: string;
  /** The exploded image (PNG), or `null` when it could not be rendered. */
  image: Uint8Array | null;
  bom: Bom;
  steps: ReadonlyArray<{ number: number; text: string; problem: boolean }>;
  findings: readonly ExportFinding[];
}

export function assemblySheetHtml(input: SheetInput, lang: Lang): string {
  const { bom } = input;
  const text = EXPORT_TEXT[lang].sheet;
  const bomText = EXPORT_TEXT[lang].bom;
  const body: string[] = [`<h1>${htmlEscape(input.title)}</h1>`, `<p class="date">${htmlEscape(input.date)}</p>`];
  if (input.image) body.push(`<img src="data:image/png;base64,${base64(input.image)}" alt="${text.image}">`);

  body.push(`<h2>${text.prepare}</h2>`);
  if (bom.pieces.length > 0) {
    body.push(`<h3>${text.printed}</h3>`, '<table>', head(...Object.values(EXPORT_HEADERS[lang].sheetPrinted)));
    for (const piece of bom.pieces) body.push(`<tr>${cell(piece.number)}${cell(piece.name)}${cell(materialText(piece.material, lang))}${cell(String(piece.count))}</tr>`);
    body.push('</table>');
  }
  if (bom.machined.length > 0) {
    body.push(`<h3>${text.machinedMetal}</h3>`, '<table>', head(...Object.values(EXPORT_HEADERS[lang].sheetMachined)));
    for (const row of bom.machined) {
      body.push(`<tr>${cell(row.name)}${cell(materialLabel(row.material, lang))}${cell(formatSize(row.sizeMm))}${cell(joinList(lang, row.features))}</tr>`);
    }
    body.push('</table>');
  }
  if (bom.bought.length > 0 || bom.standard.length > 0) {
    body.push(`<h3>${text.toBuy}</h3>`, '<table>', head(...Object.values(EXPORT_HEADERS[lang].sheetToBuy)));
    for (const row of bom.bought) body.push(`<tr>${cell(row.name)}${cell(formatSize(row.sizeMm))}${cell(String(row.count))}${cell(bomText.boughtNote)}</tr>`);
    for (const row of bom.standard) body.push(`<tr>${cell(row.label)}${cell('')}${cell(String(row.quantity))}${cell(row.problem ? bomText.standardProblem : '')}</tr>`);
    body.push('</table>');
  }
  if (bom.pieces.length > 0) body.push(`<p class="note">${text.totalVolume({ cm3: formatCm3(bom.totalVolumeMm3) })}</p>`);
  if (bom.pieces.length === 0 && bom.machined.length === 0 && bom.bought.length === 0 && bom.standard.length === 0) body.push(`<p>${text.nothing}</p>`);

  body.push(`<h2>${text.steps}</h2>`);
  if (input.steps.length === 0) {
    body.push(`<p>${text.noSteps}</p>`);
  } else {
    body.push('<ol>');
    for (const step of input.steps) {
      body.push(`<li value="${step.number}">${htmlEscape(step.text)}${step.problem ? `<p class="problem">${text.stepProblem}</p>` : ''}</li>`);
    }
    body.push('</ol>');
  }

  body.push(`<h2>${text.problems}</h2>`);
  const problems = input.findings.filter(finding => finding.severity !== 'info');
  if (problems.length === 0) body.push(`<p>${text.noIssues}</p>`);
  else {
    body.push('<ul>', ...problems.map(finding => `<li>${bomText.severity[finding.severity]}${colon(lang)}${htmlEscape(finding.message)}</li>`), '</ul>');
  }
  const infos = input.findings.length - problems.length;
  if (infos > 0) body.push(`<p class="note">${text.moreNotes({ n: infos })}</p>`);

  body.push(`<p class="note">${text.tolerance}</p>`, `<p class="note">${bomText.concept}</p>`);

  return [
    '<!doctype html>',
    `<html lang="${HTML_LANG[lang]}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${htmlEscape(text.title({ title: input.title }))}</title>`,
    `<style>\n${STYLE}\n</style>`,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
