import { describe, expect, it } from 'vitest';
import { hasCjk } from '../../shared/i18n/format';
import { AGENT_TEXT } from '../../shared/i18n/agent';
import { EditError, editErrorText, type EditErrorCode } from '../../shared/edit';
import { ModelError, modelErrorText, type ModelErrorCode, validateDesign } from '../../shared/model';
import { demoModel, demoModelFor } from '../../shared/demo';
import { fitTextFor, FIT_TEXT, sourceLabelFor } from '../../shared/fit-text';
import { faceLabel } from '../../shared/joint';
import { findingText, FINDING_SEVERITY, reasonText, type FindingCode, type FindingParams, type Reason } from '../../shared/joint-rules';
import { materialLabel } from '../../shared/materials';
import { assemblyNotes, jointBom } from '../../shared/kit';
import { exportSummary } from '../../shared/export-plan';
import { unknownToolLabel, UNKNOWN_TOOL_LABEL } from '../../shared/agent';
import { DEFAULT_PRINTER_PROFILE } from '../../shared/printer';
import { WorkspaceError, addObject, createObject, emptyWorkspace, workspaceErrorText, type WorkspaceErrorCode } from '../../shared/workspace';
import { CREATED_AT, twoBoxes } from '../fixtures/joint-workspace';
import { badgeText, debugLine, handStatus, trackingDebugLine } from '../../src/hands/text';
import { EMPTY_TARGET } from '../../src/hands/types';
import { createStats } from '../../src/hands/stats';
import { askAgentText, findingLine, JOINT_NOTICES, jointStateLabel, methodSummary, sideName } from '../../src/joints/labels';
import { bomCsv, bomMarkdown, type Bom } from '../../src/export/bom';
import { assemblySheetHtml } from '../../src/export/sheet';
import { threeMfModelXml } from '../../src/export/threemf';
import { EXPORT_SEVERITY, exportMessage } from '../../src/export/findings';
import { sameSnapshot, snapshotKey } from '../../src/export/dialog-model';

/** Every finding parameter at its empty value, so each case names only what it needs. */
const NONE: FindingParams = { n: 0, item: '', part: '', material: '', glue: '', sameObject: false };
const params = (over: Partial<FindingParams>): FindingParams => ({ ...NONE, ...over });

const PROFILE = DEFAULT_PRINTER_PROFILE;

describe('findingText (english-ui R55)', () => {
  it('gives the Traditional Chinese text of every code, unchanged', () => {
    const zh: Array<[FindingCode, FindingParams, string]> = [
      ['APART', params({ sameObject: true }), '接合面已分開，請調整零件。'],
      ['APART', params({ sameObject: false }), '已分開，可按「重新對齊」。'],
      ['NO_FACE', NONE, '接合面已不存在，請刪除這個接合。'],
      ['NO_ROOM', params({ n: 2, item: 'insert' }), '接合面太小，放不下 2 個熱壓螺母。'],
      ['TOO_THIN', params({ part: '外殼', item: 'insert' }), '「外殼」太薄，放不下熱壓螺母。'],
      ['NO_LENGTH', params({ item: 'screw' }), '沒有合適長度的標準螺絲。'],
      ['OVERLAP', NONE, '與另一個接合的孔位重疊。'],
      ['COMPONENT_FEATURE', params({ part: '外殼', item: 'counterbore' }), '「外殼」是外購件，無法加工螺絲頭沉孔。'],
      ['GLUE_POOR', params({ material: 'nylon', glue: 'ca' }), '「尼龍」不易用瞬間膠黏合。'],
      ['SOLVENT_NOT_ABS', NONE, '溶劑黏合只適用於兩側都是 ABS。'],
      ['METAL_GLUE', NONE, '金屬與塑膠建議用螺絲或銷固定。'],
      ['INSERT_UNSUITABLE', params({ material: 'resin' }), '「樹脂」不適合熱壓螺母。'],
      ['BOSS_COLLIDES', params({ part: '電池' }), '螺柱會碰到「電池」。'],
      ['SAME_MATERIAL', NONE, '同材質接合最容易。'],
      ['NO_MATERIAL', NONE, '未指定材料，先以一般 FDM 塑膠估算。'],
      ['PETG_EXTRA', params({ n: 0.2 }), 'PETG 已加大配合間隙 0.2 mm。'],
      ['RESIN_PROFILE', NONE, '列印設定是依 FDM 調整的，樹脂列印請另行測試。'],
      ['MACHINED', NONE, '金屬零件需另行加工。'],
      ['BOSS_ADDED', NONE, '已在背面加上螺柱。'],
      ['THROUGH_HOLE', NONE, '螺絲孔貫穿到背面。'],
    ];
    for (const [code, p, text] of zh) expect(findingText({ code, params: p }, 'zh-TW')).toBe(text);
  });

  it('renders every code in English, with no Chinese and with the item in the right number', () => {
    for (const code of Object.keys(FINDING_SEVERITY) as FindingCode[]) {
      const english = findingText({ code, params: params({ n: 2, item: 'insert', part: 'Housing', material: 'nylon', glue: 'ca' }) }, 'en');
      expect(english.trim(), code).not.toBe('');
      expect(hasCjk(english), code).toBe(false);
    }
    expect(findingText({ code: 'NO_ROOM', params: params({ n: 2, item: 'insert' }) }, 'en'))
      .toBe('The joint face is too small to hold 2 heat-set inserts.');
    expect(findingText({ code: 'NO_ROOM', params: params({ n: 1, item: 'insert' }) }, 'en'))
      .toBe('The joint face is too small to hold 1 heat-set insert.');
    expect(findingText({ code: 'GLUE_POOR', params: params({ material: 'nylon', glue: 'ca' }) }, 'en'))
      .toBe('Nylon does not bond well with instant glue (CA).');
  });
});

describe('reasonText (english-ui R55)', () => {
  it('gives the Traditional Chinese reasons of a recommendation, unchanged', () => {
    const zh: Array<[Reason, string]> = [
      [{ code: 'assumedBoth' }, '尚未得知負重與拆裝需求，先假設中等負重、偶爾拆裝。'],
      [{ code: 'kindScrewInsert' }, '螺絲配熱壓螺母最牢固，也能重複拆裝。'],
      [{ code: 'kindGlue' }, '膠合不需加工，但之後無法拆開。'],
      [{ code: 'slide' }, '一側滑配，可以拆開。'],
      [{ code: 'tapped' }, '金屬側使用攻牙孔，不需熱壓螺母。'],
      [{ code: 'insertUnsuitable', material: 'resin' }, '「樹脂」不適合熱壓螺母，改用其他方式。'],
      [{ code: 'finding', finding: 'METAL_GLUE', params: NONE }, '金屬與塑膠建議用螺絲或銷固定。'],
    ];
    for (const [reason, text] of zh) expect(reasonText(reason, 'zh-TW')).toBe(text);
  });

  it('renders the reasons in English', () => {
    expect(reasonText({ code: 'kindMagnet' }, 'en')).toBe('Magnets are the easiest to take apart and suit light loads.');
    expect(reasonText({ code: 'insertUnsuitable', material: 'resin' }, 'en'))
      .toBe('Resin is not suitable for heat-set inserts, so use another method.');
    expect(reasonText({ code: 'finding', finding: 'METAL_GLUE', params: NONE }, 'en'))
      .toBe('Metal and plastic are best fixed with screws or pins.');
  });
});

describe('workspaceErrorText and WorkspaceError (english-ui R13, R55)', () => {
  it('keeps the old Traditional Chinese message of every code', () => {
    const zh: Record<WorkspaceErrorCode, string> = {
      INVALID_WORKSPACE: '工作區資料無效。',
      OBJECT_LIMIT: '工作區最多 8 個物件，請先刪除一個物件。',
      UNKNOWN_OBJECT: '找不到指定的物件。',
      DUPLICATE_OBJECT: '工作區內已有相同編號的物件。',
      INVALID_SELECTION: '選取的零件無效。',
      JOINT_LIMIT: '工作區最多 32 個接合，請先刪除一個接合。',
      UNKNOWN_JOINT: '找不到指定的接合。',
      INVALID_JOINT: '接合資料無效。',
      CANNOT_ALIGN: '兩個面的方向差太多，請先旋轉物件。',
      LINKED: '這兩個物件還透過其他接合相連，無法單獨對齊。',
      UNKNOWN_PART: '找不到指定的零件。',
      WHOLE_OBJECT: '這個零件連同子零件就是整個物件，不需要拉出。',
    };
    for (const code of Object.keys(zh) as WorkspaceErrorCode[]) {
      expect(workspaceErrorText(code, 'zh-TW')).toBe(zh[code]);
      expect(new WorkspaceError(code).message).toBe(zh[code]);
      expect(new WorkspaceError(code).code).toBe(code);
      expect(hasCjk(workspaceErrorText(code, 'en')), code).toBe(false);
    }
    expect(workspaceErrorText('OBJECT_LIMIT', 'en')).toBe('The workspace holds up to 8 objects. Delete one object first.');
  });
});

describe('editErrorText and modelErrorText (english-ui R13, R46, R55)', () => {
  it('keeps the old Traditional Chinese messages, and the fixed text for an invalid result', () => {
    expect(new EditError('NOT_APPLIED').message).toBe('這次回覆沒有可套用的修改。');
    expect(new EditError('NO_CHANGE').message).toBe('這次修改沒有改變任何內容。');
    expect(new EditError('ORPHAN', { name: '外殼' }).message).toBe('「外殼」仍依附在被刪除的零件上，請一併處理子零件。');
    expect(new EditError('REMOVE_UNKNOWN_PART', { id: 'x' }).message).toBe('找不到要刪除的零件：x');
    expect(new EditError('INVALID_RESULT').message).toBe('修改後的模型未通過驗證。');
    const codes: EditErrorCode[] = ['CONFIRM_WITH_EDITS', 'DUPLICATE_OPERATION', 'REMOVE_WITH_PART', 'UPSERT_WITHOUT_PART', 'NOT_APPLIED',
      'REMOVE_UNKNOWN_PART', 'ORPHAN', 'NO_PARTS', 'NO_CHANGE', 'INVALID_RESULT'];
    for (const code of codes) {
      const text = editErrorText({ code, params: { id: 'x', name: 'Housing' } }, 'en');
      expect(text.trim(), code).not.toBe('');
      expect(hasCjk(text), code).toBe(false);
    }
  });

  it('keeps the old Traditional Chinese model messages and renders them in English', () => {
    expect(new ModelError('DUPLICATE_PART_ID', { id: 'a' }).message).toBe('重複零件 ID：a');
    expect(new ModelError('CYCLIC_HIERARCHY').message).toBe('零件階層不可循環');
    expect(new ModelError('MODEL_REQUIRED').message).toBe('可建立的描述必須提供模型');
    expect(modelErrorText({ code: 'UNKNOWN_PARENT', params: { id: 'p' } }, 'en')).toBe('Parent part not found: p');
    expect(() => validateDesign({ status: 'unsupported', explanation: 'x', model: demoModel })).toThrow(ModelError);
  });
});

describe('faceLabel and materialLabel (english-ui R13)', () => {
  it('gives the face and material names in both languages', () => {
    expect(faceLabel('+x', 'zh-TW')).toBe('右面');
    expect(faceLabel('+x', 'en')).toBe('Right face');
    expect(faceLabel('-z', 'en')).toBe('Back face');
    expect(materialLabel('nylon', 'zh-TW')).toBe('尼龍');
    expect(materialLabel('nylon', 'en')).toBe('Nylon');
    expect(materialLabel('pla', 'en')).toBe('PLA');
    expect(materialLabel('aluminium', 'zh-TW')).toBe('鋁');
  });
});

describe('kit texts: jointBom and assemblyNotes (english-ui R13)', () => {
  const ws = twoBoxes({ joint: true });

  it('keeps the Traditional Chinese labels and gives English ones', () => {
    const zh = jointBom(ws, PROFILE, 'zh-TW');
    const en = jointBom(ws, PROFILE, 'en');
    expect(zh.map(item => item.quantity)).toEqual(en.map(item => item.quantity));
    expect(en.length).toBe(zh.length);
    for (const item of en) expect(hasCjk(item.label), item.label).toBe(false);
  });

  it('gives assembly notes in English with the same joints in the same order', () => {
    const zh = assemblyNotes(ws, PROFILE, 'zh-TW');
    const en = assemblyNotes(ws, PROFILE, 'en');
    expect(en.map(note => note.jointId)).toEqual(zh.map(note => note.jointId));
    for (const note of en) expect(hasCjk(note.text), note.text).toBe(false);
  });
});

describe('exportSummary in English (english-ui R32)', () => {
  it('gives the summary note and the object names in English and the same numbers', () => {
    const ws = addObject(emptyWorkspace(), createObject(emptyWorkspace(), { id: 'demo', model: demoModelFor('en'), source: 'demo', providerModel: 'none', createdAt: CREATED_AT }));
    const zh = exportSummary(ws, { scope: 'workspace', objectId: null }, PROFILE, 'zh-TW');
    const en = exportSummary(ws, { scope: 'workspace', objectId: null }, PROFILE, 'en');
    expect(en.objects).toEqual(zh.objects);
    expect(en.objects[0]!.name).toBe('Dual-lens concept device');
    expect(hasCjk(en.note)).toBe(false);
    expect(en.note).toMatch(/^\d+ printed parts? /);
    expect(zh.note).toMatch(/^列印零件 \d+ 個（/);
    expect(en.note.replace(/\D/g, '')).toBe(zh.note.replace(/\D/g, ''));
  });
});

describe('unknownToolLabel (english-ui R57)', () => {
  it('keeps the old constant and gives the English label', () => {
    expect(UNKNOWN_TOOL_LABEL).toBe('其他步驟');
    expect(unknownToolLabel('zh-TW')).toBe('其他步驟');
    expect(unknownToolLabel('en')).toBe(AGENT_TEXT.en.unknownTool);
    expect(unknownToolLabel('en')).toBe('Other step');
  });
});

describe('demoModelFor (english-ui R37)', () => {
  it('has the same ids and geometry in both languages, and the zh-TW demo is the old one', () => {
    const english = demoModelFor('en');
    expect(english.parts.map(part => part.id)).toEqual(demoModel.parts.map(part => part.id));
    for (const [index, part] of demoModel.parts.entries()) {
      const other = english.parts[index]!;
      expect({ ...other, name: part.name }).toEqual(part);
    }
    expect(demoModelFor('zh-TW')).toEqual(demoModel);
    expect(demoModel.name).toBe('雙鏡頭概念裝置');
    expect(demoModel.parts.map(part => part.name)).toContain('外殼');
    expect(english.name).toBe('Dual-lens concept device');
    expect(hasCjk(english.name + english.summary + english.assumptions.join(' ') + english.parts.map(part => part.name).join(' '))).toBe(false);
  });
});

describe('converted fit texts (english-ui R13, R53)', () => {
  it('keeps the old Traditional Chinese strings under their old names', () => {
    expect(FIT_TEXT.fitOutOfRange).toBe('調整後的尺寸超出零件的限制。請換一個環形零件、縮小餘量，或請 AI 調整。');
    expect(FIT_TEXT.noRingToFit).toBe('找不到可以環繞手腕的零件。請先指定環形零件，或讓物件有一個環。');
    expect(FIT_TEXT.resizeExplanation('外殼')).toBe('調整環形零件「外殼」的內圍以符合手腕。');
    expect(FIT_TEXT.resizeNeedsAi).toBe('這個形狀請交給 AI 調整。');
    expect(FIT_TEXT.tapeRange(1, 3)).toBe('請輸入 1–3 mm 之間的數值。');
    expect(FIT_TEXT.range('presses', { cls: 'p', fromDeg: 60, toDeg: 110, midDeg: 90 } as never)).toBe('壓迫：拇指側 60°–110°');
  });

  it('gives the English texts and the English labels', () => {
    const en = fitTextFor('en');
    expect(en.fitOutOfRange).toContain('adjusted size');
    expect(hasCjk(en.fitOutOfRange + en.noRingToFit + en.resizeNeedsAi + en.tapeRange(1, 3) + en.resizeExplanation('Ring'))).toBe(false);
    expect(en.resizeExplanation('Ring')).toBe('Adjust the inside of the ring part “Ring” to fit the wrist.');
    expect(sourceLabelFor('en', 'card')).toBe('card calibration');
    expect(sourceLabelFor('zh-TW', 'card')).toBe('卡片校正');
  });
});

describe('hand control in English (english-ui Task 5, design 7.4)', () => {
  const OPEN = { level: 'full' as const, reason: null };
  const base = { tracker: 'ready' as const, gate: OPEN, cancelledAt: null, now: 0, handSeen: true };
  it('gives the English status line for each state', () => {
    expect(handStatus({ ...base, tracker: 'loading', handSeen: false }, 'en')).toEqual({
      state: 'loading', text: 'Loading the hand tracking model (the first time takes about 20–30 seconds).',
    });
    expect(handStatus({ ...base, tracker: 'load-error' }, 'en')).toEqual({ state: 'error', text: 'Hand tracking is not available. You can still use the mouse.' });
    expect(handStatus({ ...base, gate: { level: 'off', reason: 'slow' } }, 'en').text).toBe(
      'Hand tracking is too slow on this computer, so hand control is off. The skeleton still shows. Use the mouse.',
    );
    expect(handStatus({ ...base, gate: { level: 'view-only', reason: 'agent' } }, 'en').text).toBe('The agent is working. Hand control can only turn the view.');
    expect(handStatus({ ...base, gate: { level: 'view-only', reason: 'exploded' }, fistEnabled: false }, 'en').text).toBe(
      'Exploded view is on. Hand control can only turn the view. Close it to grab parts.',
    );
    expect(handStatus({ ...base, gate: { level: 'view-only', reason: 'exploded' }, fistEnabled: true }, 'en').text).toBe(
      'Exploded view is on. A pinch can only turn the view, but a fist can still move the whole object. Close it to grab parts.',
    );
    expect(handStatus({ ...base, cancelledAt: 1000, now: 1000 }, 'en')).toEqual({ state: 'cancelled', text: 'Hand tracking was lost. This move was cancelled.' });
    expect(handStatus({ ...base, handSeen: false }, 'en')).toEqual({
      state: 'hint', text: 'Hold your hand up to the camera. Pinch a part to move it, or pinch empty space to turn the view.',
    });
    for (const status of [handStatus(base, 'en'), handStatus({ ...base, tracker: 'loading' }, 'en')]) expect(hasCjk(status.text)).toBe(false);
  });
  it('gives the English badge for each state, with the name in the text as it is', () => {
    const view = { target: EMPTY_TARGET, gesture: 'hold' as const, value: null };
    expect(badgeText({ ...view, state: 'hover', target: { kind: 'screen', id: 'x', label: 'Arm' } }, 'en')).toBe('Hand: aiming at Arm');
    expect(badgeText({ ...view, state: 'hover' }, 'en')).toBe('Hand: standing by');
    expect(badgeText({ ...view, state: 'hold', objectName: 'Demo' }, 'en')).toBe('Hand: holding Demo');
    expect(badgeText({ ...view, state: 'hold', input: 'pinch', objectName: 'Demo' }, 'en')).toBe('Hand: pinching Demo');
    expect(badgeText({ ...view, state: 'hold', gesture: 'assemble', ready: true }, 'en')).toBe('Hand: ready to join');
    expect(badgeText({ ...view, state: 'join', gesture: 'explode', value: 45 }, 'en')).toBe('Hand: pulling apart 45%');
    expect(badgeText({ ...view, state: 'join', gesture: 'rotate', value: -35 }, 'en')).toBe('Hand: rotating with both hands -35°');
    expect(badgeText({ ...view, state: 'locked', inert: true }, 'en')).toBe('Hand: the other hand is working');
    expect(badgeText({ ...view, state: 'fist' }, 'en')).toBe('Hand: fist');
    expect(badgeText({ ...view, state: 'none' }, 'en')).toBe('');
    expect(badgeText({ ...view, state: 'hover', target: { kind: 'screen', id: 'x', label: 'Arm' } }, 'zh-TW')).toBe('手勢：對準 Arm');
  });
  it('gives the English debug line, with the same numbers as the Chinese one', () => {
    const tracking = { delegate: 'GPU' as const, fps: 22.4, inferenceMs: 48.2, hands: 2, pinchMm: [24.3, null] };
    expect(trackingDebugLine(tracking, 'en')).toBe('GPU · 22 fps · Inference 48 ms · 2 hands · Pinch 24 / — mm');
    expect(trackingDebugLine(tracking, 'zh-TW')).toBe('GPU · 每秒 22 幀 · 辨識 48 ms · 2 隻手 · 捏合 24／— mm');
    expect(trackingDebugLine({ ...tracking, hands: 1, pinchMm: [], minFps: 0, lossMs: 2000 }, 'en')).toBe(
      'GPU · 22 fps · Inference 48 ms · 1 hand · Speed gate 0 frames · Loss limit 2000 ms',
    );
    const idle = { delegate: null, fps: null, inferenceMs: null, hands: 0, pinchMm: [], gesture: 'none' as const };
    expect(debugLine(createStats(), idle, 'en')).toBe(
      '— · — fps · Inference — ms · 0 hands · Gesture none · Drags 0 / done 0 / cancelled 0 / lost while dragging 0 (longest 0 ms) · Two hands 0 · Inert pinches 0',
    );
    expect(hasCjk(debugLine(createStats(), idle, 'en'))).toBe(false);
  });
});

describe('export kit in English (english-ui Task 5, design 7.3 and 7.4)', () => {
  const WHOLE = { scope: 'workspace' as const, objectId: null };
  const bom: Bom = {
    pieces: [{
      number: 'P01', name: 'Housing', objectId: 'o', objectName: 'Box', material: 'pla', count: 2, sizeMm: { x: 10, y: 20, z: 30 },
      volumeMm3: 1000, file: 'stl/P01-housing.stl', partNames: ['Housing', 'Lid'],
    }],
    bought: [], machined: [], standard: [], totalVolumeMm3: 2000,
  };
  it('writes the BOM header row in English with the byte-order mark and CRLF', () => {
    const csv = bomCsv(bom, 'en');
    expect(csv.startsWith('\uFEFFCategory,No.,Name,Object,Material,Size (mm),Quantity,Volume per piece (cm³),File,Parts included,Used in steps,Note\r\n')).toBe(true);
    expect(csv.split('\r\n')[1]!.startsWith('Printed,P01,Housing,Box,PLA,')).toBe(true);
    expect(hasCjk(csv)).toBe(false);
    expect(bomCsv(bom, 'zh-TW').startsWith('\uFEFF類別,編號,名稱,物件,材料,')).toBe(true);
  });
  it('writes the Markdown headings and the no-problem line in English', () => {
    const md = bomMarkdown(bom, [], { title: 'Demo', date: '2026-11-21' }, 'en');
    expect(md.split('\n')[0]).toBe('# Bill of materials (BOM)');
    expect(md).toContain('## Print pieces');
    expect(md).toContain('## Problems\n\nNo errors or warnings.');
    expect(hasCjk(md)).toBe(false);
  });
  it('writes the assembly sheet in English, escapes a hostile English part name, and keeps the zh-TW head', () => {
    const hostile: Bom = { ...bom, pieces: [{ ...bom.pieces[0]!, name: '<img src=x onerror=alert(1)>' }] };
    const html = assemblySheetHtml({ title: 'Demo', date: '2026-11-21', image: null, bom: hostile, steps: [{ number: 1, text: 'Fix the lid', problem: false }], findings: [] }, 'en');
    expect(html.startsWith('<!doctype html>\n<html lang="en">\n<head>\n')).toBe(true);
    expect(html).toContain('<title>Assembly guide: Demo</title>');
    expect(html).toContain('<h2>Assembly steps</h2>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
    expect(assemblySheetHtml({ title: 'Demo', date: '2026-11-21', image: null, bom, steps: [], findings: [] }, 'zh-TW')).toContain('<html lang="zh-Hant-TW">');
  });
  it('writes xml:lang="en" into the 3MF model', () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) };
    const xml = threeMfModelXml({ title: 'Demo', objects: [{ number: 'P01', name: 'Box', color: '#CCCCCC', mesh, copies: 1 }] }, 'en');
    expect(xml).toContain('<model unit="millimeter" xml:lang="en" ');
  });
  it('treats a change of language as a new snapshot, so the kit is prepared again', () => {
    const ws = twoBoxes({ joint: true });
    const zh = snapshotKey(ws, WHOLE, PROFILE, 'zh-TW');
    const en = snapshotKey(ws, WHOLE, PROFILE, 'en');
    expect(sameSnapshot(zh, zh)).toBe(true);
    expect(sameSnapshot(zh, en)).toBe(false);
    expect(sameSnapshot(en, snapshotKey(ws, WHOLE, PROFILE, 'en'))).toBe(true);
  });
  it('writes every export finding in English without Chinese characters', () => {
    const params = { a: 'A', b: 'B', method: 'Magnet', part: 'Motherboard', piece: 'Shell', n: 2 };
    for (const code of Object.keys(EXPORT_SEVERITY) as Array<keyof typeof EXPORT_SEVERITY>) {
      const message = exportMessage(code, params, 'en');
      expect(message.length, code).toBeGreaterThan(0);
      expect(hasCjk(message), code).toBe(false);
    }
    expect(exportMessage('COMPONENT_SEALED', { part: 'Motherboard', piece: 'Shell' }, 'en')).toBe(
      'The bought component “Motherboard” is sealed inside “Shell”. Put it in during printing, or split the shell into a body and a lid.',
    );
    expect(exportMessage('COMPONENT_SEALED', { part: '主板', piece: '外殼' }, 'zh-TW')).toBe('外購件「主板」被封在「外殼」裡面，需要在列印中途放入，或把外殼分成殼體和上蓋。');
  });
});

describe('joint UI in English (english-ui Task 5, design 7.2 and 7.4)', () => {
  it('gives the English joint labels, names and notices, and keeps the zh-TW ones', () => {
    expect(jointStateLabel('problem', 'en')).toEqual({ text: 'Problem', icon: '⚠' });
    expect(jointStateLabel('pending', 'zh-TW').text).toBe('待確認');
    expect(sideName('Box', 'lid', 'en')).toBe('Box / lid');
    expect(sideName('甲', '外殼', 'zh-TW')).toBe('甲・外殼');
    expect(methodSummary({ kind: 'magnet', magnet: 'd6x3', count: 2 }, 'en')).toBe('Magnet 6×3 mm ×2');
    expect(methodSummary({ kind: 'screw-insert', size: 'M3', count: 2, insertSide: 'a' }, 'en')).toBe('Heat-set insert + screw M3 ×2');
    expect(JOINT_NOTICES.joined('A', 'B', 'en')).toBe('Joined “A” and “B”. Check how they are fixed.');
    expect(JOINT_NOTICES.cascade(2, 'en')).toBe('Removed 2 joints with it.');
    expect(JOINT_NOTICES.cascade(1, 'en')).toBe('Removed 1 joint with it.');
    expect(JOINT_NOTICES.rejected('en')).toBe('This joint change did not pass validation, so it was not applied.');
    expect(askAgentText('A', 'B', 'en')).toBe('Please help me choose how to fix the joint “A” ↔ “B”. Ask me about the load and disassembly needs first.');
    expect(findingLine({ jointId: 'j', severity: 'error', code: 'NO_FACE', params: NONE, message: '' }, 'en')).toEqual({
      severity: 'error', icon: '✕', text: 'The joint face no longer exists. Delete this joint.',
    });
    for (const text of [JOINT_NOTICES.noFaceOnPart('en'), askAgentText('A', 'B', 'en'), methodSummary({ kind: 'glue', glue: 'ca' }, 'en')]) {
      expect(hasCjk(text)).toBe(false);
    }
  });
});
