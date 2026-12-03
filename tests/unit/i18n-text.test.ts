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
