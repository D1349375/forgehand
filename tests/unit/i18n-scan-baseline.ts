/**
 * Per-file counts of Chinese text that still sits outside the string tables (english-ui R48, decision 9 (b)).
 *
 * How it was made: on 2026-11-27, in english-ui Task 2, from the scan of i18n-scan.test.ts. For every .ts, .tsx
 * and .html file under src/, shared/ and server/ (and index.html) outside the table folders, the number of lines
 * that strayLines reports: a CJK character on a line that is not comment-only. The counts are those of the
 * committed files plus Task 2's own edits (server/agent.ts lost three lines to server/i18n/instructions.ts).
 * Files that other sessions had changed but not committed contributed their committed lines, and none of them
 * had a different count. A file that is not listed has a baseline of 0.
 * Task 3 (part a, shared/): every shared/ entry was removed because its count reached 0. Total then: 514 lines in 51 files.
 * Task 3 (part b, server/): every server/ entry was removed because its count reached 0. The one line left in
 * server/provider.ts (the edit rule's Chinese words for "this", english-ui R23) is an allowed entry in i18n-scan.test.ts.
 *
 * What the scan does with it: a file whose count is above its baseline fails, and so does a file that is not
 * listed and has any stray line, so new Chinese text cannot get in. A count below the baseline passes and prints
 * a reminder to lower the entry.
 *
 * Who changes it: Tasks 3 to 5 lower an entry, or delete it when the count reaches 0, in the same task that moves
 * those strings into tables. Task 6 turns STRICT on in i18n-scan.test.ts and deletes this file. Never raise
 * a number to make the scan pass: move the text into the area's table instead (.kiro/steering/hackathon.md).
 */
export const SCAN_BASELINE: Readonly<Record<string, number>> = Object.freeze({
  'index.html': 2,
  'src/App.tsx': 68,
  'src/agent/AgentPanel.tsx': 18,
  'src/agent/labels.ts': 3,
  'src/agent/request.ts': 1,
  'src/agent/run-reducer.ts': 1,
  'src/agent/useAgentRun.ts': 3,
  'src/export/ExportDialog.tsx': 16,
  'src/export/bom.ts': 25,
  'src/export/dialog-model.ts': 5,
  'src/export/findings.ts': 13,
  'src/export/pieces.ts': 2,
  'src/export/prepare.ts': 2,
  'src/export/sheet.ts': 18,
  'src/hands/text.ts': 34,
  'src/joints/JointCard.tsx': 22,
  'src/joints/JointPanel.tsx': 9,
  'src/joints/PrinterPanel.tsx': 8,
  'src/joints/card-model.ts': 13,
  'src/joints/labels.ts': 32,
  'src/print/printable.ts': 1,
  'src/scene/SceneViewport.tsx': 5,
  'src/scene/geometry.ts': 6,
  'src/workspace/ObjectPanel.tsx': 9,
  'src/workspace/app-rules.ts': 2,
  'src/workspace/object-panel.ts': 2,
});
