import { defineText } from '../../shared/i18n/define';

/**
 * The model-facing labels of the per-round workspace snapshot and of the agent's input (english-ui R24,
 * design 5.4). The model sees one language besides user content, so these follow the request language.
 * Object and part names are quoted by the caller with `quote(lang, name)`; ids and numbers are passed in.
 */
export const SNAPSHOT_TEXT = defineText({
  'zh-TW': {
    noObjects: '工作區沒有物件。',
    objectCount: (p: { count: number; max: number }) => `工作區共 ${p.count} 個物件（上限 ${p.max}）：`,
    objectLine: (p: { id: string; name: string; parts: number; position: string; rotation: string; material: string; active: string }) =>
      `- ${p.id}${p.name}${p.parts} 個零件，位置 ${p.position} m，角度 ${p.rotation}°，材料 ${p.material}${p.active}`,
    activeMark: '【目前物件】',
    activeObject: (p: { name: string; parts: string; selected: string; explode: number }) =>
      `目前物件${p.name}的零件：${p.parts}。已選取：${p.selected}。爆炸圖程度：${p.explode}%。`,
    noneSelected: '無',
    tryOn: (p: { on: boolean }) => `試戴：${p.on ? '已開啟' : '關閉'}。`,
    jointCount: (p: { count: number }) => `接合 ${p.count} 個：`,
    jointLine: (p: { id: string; sides: string; method: string; confirmed: string; load: string; disassembly: string; problems: string }) =>
      `- ${p.id}：${p.sides}，${p.method}，${p.confirmed}，負重 ${p.load}，拆裝 ${p.disassembly}${p.problems}`,
    confirmed: { yes: '已確認', no: '待確認' },
    problems: (p: { list: string }) => `，問題：${p.list}`,
    turn: (p: { instruction: string; reply: string }) => `使用者：${p.instruction}\n回覆：${p.reply}`,
    historyBlock: (p: { text: string }) => `先前對話：\n${p.text}`,
    roundBlock: (p: { text: string }) => `本次工具執行記錄：\n${p.text}`,
    round: (p: { n: number; tool: string; args: string; ok: string; summary: string }) =>
      `工具呼叫 ${p.n}：${p.tool}(${p.args})\n結果：${p.ok} — ${p.summary}`,
    stateBlock: (p: { snapshot: string }) => `目前狀態：${p.snapshot}`,
    instructionBlock: (p: { instruction: string }) => `使用者指示：${p.instruction}`,
    resultOk: 'ok',
    resultFailed: 'failed',
  },
  en: {
    noObjects: 'The workspace has no objects.',
    objectCount: (p: { count: number; max: number }) => `The workspace has ${p.count} objects (limit ${p.max}):`,
    objectLine: (p: { id: string; name: string; parts: number; position: string; rotation: string; material: string; active: string }) =>
      `- ${p.id}${p.name}, ${p.parts} parts, position ${p.position} m, rotation ${p.rotation}°, material ${p.material}${p.active}`,
    activeMark: ' [active object]',
    activeObject: (p: { name: string; parts: string; selected: string; explode: number }) =>
      `Active object ${p.name}, parts: ${p.parts}. Selected: ${p.selected}. Exploded view: ${p.explode}%.`,
    noneSelected: 'none',
    tryOn: (p: { on: boolean }) => `Try-on: ${p.on ? 'on' : 'off'}.`,
    jointCount: (p: { count: number }) => `Joints: ${p.count}:`,
    jointLine: (p: { id: string; sides: string; method: string; confirmed: string; load: string; disassembly: string; problems: string }) =>
      `- ${p.id}: ${p.sides}, ${p.method}, ${p.confirmed}, load ${p.load}, disassembly ${p.disassembly}${p.problems}`,
    confirmed: { yes: 'confirmed', no: 'pending' },
    problems: (p: { list: string }) => `, problems: ${p.list}`,
    turn: (p: { instruction: string; reply: string }) => `User: ${p.instruction}\nReply: ${p.reply}`,
    historyBlock: (p: { text: string }) => `Earlier conversation:\n${p.text}`,
    roundBlock: (p: { text: string }) => `Tool log of this run:\n${p.text}`,
    round: (p: { n: number; tool: string; args: string; ok: string; summary: string }) =>
      `Tool call ${p.n}: ${p.tool}(${p.args})\nResult: ${p.ok} — ${p.summary}`,
    stateBlock: (p: { snapshot: string }) => `Current state: ${p.snapshot}`,
    instructionBlock: (p: { instruction: string }) => `User instruction: ${p.instruction}`,
    resultOk: 'ok',
    resultFailed: 'failed',
  },
});
