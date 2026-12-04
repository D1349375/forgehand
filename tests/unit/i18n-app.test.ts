import { describe, expect, it } from 'vitest';
import { hasCjk } from '../../shared/i18n/format';
import { addObject, emptyWorkspace, type Workspace } from '../../shared/workspace';
import { demoModelFor } from '../../shared/demo';
import { AGENT_UI } from '../../src/i18n/agent';
import { APP_TEXT, CLI_DEFAULT_MODEL_MARKER, LANGUAGE_NAME, modelName } from '../../src/i18n/app';
import { SCENE_TEXT, sceneFailureText, sceneLabels } from '../../src/i18n/scene';
import { EDIT_MOMENT_TEXT, OBJECT_TEXT, objectNameText } from '../../src/i18n/workspace';
import { CLOSE_LABELS, CREATE_TEXT, DETAILS_TEXT, HUD_TEXT, PANEL_TITLES, PART_TEXT } from '../../src/i18n/workbench-text';
import { resultText } from '../../src/agent/labels';
import { errorMessageFromBody } from '../../src/agent/request';
import { agentRunReducer, initialAgentRunState, type AgentRunState } from '../../src/agent/run-reducer';
import { canApplyEdit } from '../../src/workspace/app-rules';
import { OBJECT_NAME_MAX, ObjectNameError, renameObject } from '../../src/workspace/object-panel';
/** An empty workspace with one object, which is active. */
const oneObject = (): Workspace => addObject(emptyWorkspace(), {
  id: 'a', model: demoModelFor('zh-TW'), transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
  source: 'demo', providerModel: '本機示範資料', edited: false, material: null, createdAt: '2026-12-04T00:00:00.000Z',
});
describe('App texts with parameters (design 6.5)', () => {
  it('builds the English timeout sentence from the request kind and the retained sentence', () => {
    expect(APP_TEXT.en.errors.timedOut({ kind: APP_TEXT.en.requestKind.generate, retained: APP_TEXT.en.retained.none }))
      .toBe('This generation timed out. No model has been made yet. You can retry or simplify the description.');
  });
  it('keeps the zh-TW timeout sentence exactly as it was', () => {
    expect(APP_TEXT['zh-TW'].errors.timedOut({ kind: '修改', retained: '目前模型未變更。' })).toBe('這次修改已逾時，目前模型未變更。可重試或簡化描述。');
  });
  it('pluralises the English part count of a deletion', () => {
    expect(APP_TEXT.en.notice.partsDeleted({ n: 1 })).toBe('Deleted 1 part. Press Undo to go back one step.');
    expect(APP_TEXT.en.notice.partsDeleted({ n: 3 })).toBe('Deleted 3 parts. Press Undo to go back one step.');
    expect(APP_TEXT['zh-TW'].notice.partsDeleted({ n: 3 })).toBe('已刪除 3 個零件，可按「復原」回到上一步。');
  });
  it('gives the part and object counts of the panels a singular and a plural form', () => {
    expect(PART_TEXT.en.count({ n: 1 })).toBe('1 part');
    expect(PART_TEXT.en.count({ n: 2 })).toBe('2 parts');
    expect(PART_TEXT['zh-TW'].count({ n: 2 })).toBe('2 件');
    expect(OBJECT_TEXT.en.parts({ n: 1 })).toBe('1 part');
    expect(HUD_TEXT.en.caption.objects({ n: 1 })).toBe(' · 1 object in the workspace');
  });
  it('gives the English seconds of the details panel and the reply of a rejected edit', () => {
    expect(DETAILS_TEXT.en.seconds({ s: '1.20' })).toBe('1.20 s');
    expect(APP_TEXT.en.errors.editRejected({ reason: APP_TEXT.en.errors.editFailed }))
      .toBe('The edit could not be applied. The current model is unchanged.');
  });
  it('gives the English conflict sentence, which has no Chinese characters', () => {
    expect(APP_TEXT.en.notice.conflict).toBe('The AI edit conflicts with your manual change. Choose which one to keep.');
    expect(hasCjk(APP_TEXT.en.notice.conflict)).toBe(false);
  });
  it('keeps the explanation note in the language it describes (design 6.2)', () => {
    expect(APP_TEXT['zh-TW'].language.explanationNote).toBe('這段說明是英文。');
    expect(APP_TEXT.en.language.explanationNote).toBe('This explanation is in Chinese.');
  });
});
describe('the language switch (R7, R34, R39)', () => {
  it('names the language in its own words in the status line', () => {
    expect(LANGUAGE_NAME['zh-TW']).toBe('繁體中文');
    expect(APP_TEXT['zh-TW'].language.switched({ to: LANGUAGE_NAME['zh-TW'] })).toBe('已切換為繁體中文。');
    expect(APP_TEXT.en.language.switched({ to: LANGUAGE_NAME.en })).toBe('Switched to English.');
  });
  it('says why the switch is off while a request runs, in both languages', () => {
    expect(APP_TEXT['zh-TW'].language.disabledReason).toBe('生成、修改或代理執行中，完成後才能切換語言。');
    expect(APP_TEXT.en.language.disabledReason).toBe('You can switch the language when the current generation, edit or agent run is finished.');
  });
  it('clears a finished run on a switch and keeps a running one (the reducer action)', () => {
    const done: AgentRunState = { status: 'done', log: [{ id: 0, kind: 'status', label: null, text: 'x', ok: null }], reply: 'r', error: null };
    expect(agentRunReducer(done, { type: 'clear' })).toEqual(initialAgentRunState);
    const running: AgentRunState = { status: 'running', log: [{ id: 0, kind: 'tool', label: 'a', text: null, ok: null }], reply: null, error: null };
    expect(agentRunReducer(running, { type: 'clear' })).toBe(running);
  });
});
describe('the server model marker (R27)', () => {
  it('is the language-neutral marker, and the browser shows it in each language', () => {
    expect(CLI_DEFAULT_MODEL_MARKER).toBe('cli-default');
    expect(modelName('cli-default', 'zh-TW')).toBe('CLI 設定預設');
    expect(modelName('cli-default', 'en')).toBe('CLI default');
  });
  it('shows any other model name as it is', () => {
    expect(modelName('gpt-5.1-codex', 'zh-TW')).toBe('gpt-5.1-codex');
    expect(modelName('gpt-5.1-codex', 'en')).toBe('gpt-5.1-codex');
  });
});
describe('the agent panel texts (design 6.3)', () => {
  it('renders a result line in English from the stored entry', () => {
    expect(resultText({ ok: false, code: 'UNKNOWN_TOOL', summary: 'model-facing text' }, 'en')).toBe(AGENT_UI.en.unknownStep);
    expect(resultText({ ok: false, code: 'INVALID_ARGS', summary: 'x' }, 'en')).toBe(AGENT_UI.en.invalidArgs);
    expect(resultText({ ok: false, code: 'UNKNOWN_OBJECT', summary: 'x' }, 'en')).toBe(AGENT_UI.en.unknownObject);
    expect(resultText({ ok: true, summary: 'Part set.' }, 'en')).toBe('Part set.');
  });
  it('keeps the zh-TW result lines unchanged', () => {
    expect(resultText({ ok: false, code: 'UNKNOWN_TOOL', summary: 'x' }, 'zh-TW')).toBe('代理嘗試了不支援的步驟，會改用其他方式。');
  });
  it('gives the English fallbacks of a failed request body', () => {
    expect(errorMessageFromBody(null, 429, 'en')).toBe(AGENT_UI.en.busy);
    expect(errorMessageFromBody(null, 500, 'en')).toBe(AGENT_UI.en.serviceIncomplete);
    expect(errorMessageFromBody({ error: { message: 'Server text.' } }, 400, 'en')).toBe('Server text.');
  });
});
describe('object, workspace and scene texts', () => {
  it('reports a rejected object name with a code that the panel turns into text', () => {
    const ws = oneObject();
    expect(() => renameObject(ws, 'a', '  ')).toThrow(ObjectNameError);
    try { renameObject(ws, 'a', '  '); } catch (cause) { expect((cause as ObjectNameError).code).toBe('EMPTY'); }
    try { renameObject(ws, 'a', 'x'.repeat(OBJECT_NAME_MAX + 1)); } catch (cause) { expect((cause as ObjectNameError).code).toBe('TOO_LONG'); }
    expect(objectNameText('EMPTY', OBJECT_NAME_MAX, 'en')).toBe('An object name cannot be empty.');
    expect(objectNameText('TOO_LONG', OBJECT_NAME_MAX, 'en')).toBe('An object name can be at most 500 characters.');
    expect(objectNameText('TOO_LONG', OBJECT_NAME_MAX, 'zh-TW')).toBe('物件名稱最多 500 個字。');
  });
  it('gives the AI edit notices in English, and keeps the zh-TW ones', () => {
    expect(canApplyEdit(oneObject(), 'gone', 'answer', 'en')).toEqual({ ok: false, message: EDIT_MOMENT_TEXT.en.answer });
    expect(canApplyEdit(oneObject(), 'gone', 'conflict', 'zh-TW')).toEqual({ ok: false, message: '目前顯示的已是另一個物件，這次 AI 修改沒有套用。' });
  });
  it('gives the render failures in both languages, with the kept-model variant', () => {
    expect(sceneFailureText({ kind: 'build', kept: true }, 'zh-TW')).toBe('無法建立這份 3D 模型，請調整描述後重試。上一個成功模型仍保留。');
    expect(sceneFailureText({ kind: 'build', kept: false }, 'zh-TW')).toBe('無法建立這份 3D 模型，請調整描述後重試。目前沒有可展示的模型。');
    expect(sceneFailureText({ kind: 'no-webgl' }, 'en')).toBe(SCENE_TEXT.en.failure.noWebgl);
    expect(sceneFailureText({ kind: 'lost' }, 'zh-TW')).toBe('3D 顯示暫時中斷。請重新整理頁面以恢復；可先保留目前的文字描述。');
  });
  it('gives the canvas name and the join cue for each language', () => {
    expect(sceneLabels('zh-TW').joinCue).toBe('可以接合');
    expect(sceneLabels('en').joinCue).toBe('Ready to join');
    expect(sceneLabels('zh-TW').canvas).toBe('3D 概念模型，可拖曳旋轉、滾輪縮放，點擊零件即可選取');
    expect(hasCjk(sceneLabels('en').canvas)).toBe(false);
  });
});
describe('workbench English wording (item 3b of the task)', () => {
  it('uses the glossary terms', () => {
    expect(HUD_TEXT.en.hands).toBe('Hand control');
    expect(HUD_TEXT.en.explode.amount).toBe('Explode amount');
    expect(PANEL_TITLES.en.printer).toBe('Printer settings');
    expect(CLOSE_LABELS.en.printer).toBe('Close printer settings');
    expect(CREATE_TEXT.en.tabEdit).toBe('Edit current model');
    expect(CREATE_TEXT.en.tabCreate).toBe('New object');
  });
  it('keeps the zh-TW side of those entries', () => {
    expect(HUD_TEXT['zh-TW'].hands).toBe('手勢');
    expect(HUD_TEXT['zh-TW'].explode.amount).toBe('拆開程度');
    expect(PANEL_TITLES['zh-TW'].printer).toBe('列印設定');
    expect(CREATE_TEXT['zh-TW'].tabEdit).toBe('修改目前模型');
  });
});
