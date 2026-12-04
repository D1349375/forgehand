import { defineText, localized, type Localized } from '../../shared/i18n/define';

/**
 * The agent tools' texts: result summaries, fixed tool errors and joint wording (english-ui R21, R22,
 * design 5.3). A tool reads `TOOL_TEXT[langOf(state)]`. User content (object and part names, ids) is
 * quoted by the caller with `quote(lang, name)`, so the tables hold no user text. Tool display names are
 * the `labels` section, read with `toolLabel(key)` by each tool definition (design 5.3).
 */
export const TOOL_TEXT = defineText({
  'zh-TW': {
    labels: {
      generateDesign: '生成設計',
      editDesign: '修改設計',
      explodeView: '爆炸圖',
      getProjectState: '檢視目前狀態',
      selectParts: '選取零件',
      setActiveObject: '切換物件',
      setTransform: '移動物件',
      removeObject: '移除物件',
      createJoint: '建立接合',
      updateJoint: '設定接合',
      removeJoint: '移除接合',
      setMaterial: '設定材料',
      prepareExport: '準備匯出',
      setCameraImage: '鏡頭畫面',
    },
    common: {
      noModel: '目前沒有模型，請先生成設計。',
      unknownObject: (p: { id: string }) => `工作區沒有 id 為${p.id}的物件。`,
      unknownTool: (p: { name: string; tools: string }) => `沒有名為${p.name}的工具。可用工具：${p.tools}。`,
      invalidArgs: (p: { tool: string; reason: string; signature: string }) => `工具${p.tool}的參數無效：${p.reason}格式：${p.signature}。`,
      argReason: {
        notJson: 'argsJson 不是有效的 JSON。',
        notObject: 'argsJson 必須是 JSON 物件。',
        unknownKey: '包含此工具不接受的參數。',
        missingArg: (p: { key: string }) => `缺少參數 ${p.key}。`,
        badValue: (p: { key: string }) => `參數 ${p.key} 的值不正確。`,
        badFormat: '參數格式不符。',
      },
    },
    joint: {
      load: { light: '輕', medium: '中', heavy: '重' },
      disassembly: { never: '不拆', sometimes: '偶爾', often: '經常' },
      unknownNeed: '未指定',
      side: (p: { object: string; part: string; face: string }) => `${p.object}${p.part}（${p.face}）`,
      unknownPart: (p: { object: string; part: string }) => `工作區的${p.object}沒有 id 為${p.part}的零件。`,
      method: {
        screw: (p: { name: string; size: string; count: number; side: string }) => `${p.name} ${p.size}×${p.count}，螺母在 ${p.side} 側`,
        pin: (p: { name: string; diameter: number; count: number; fit: string }) => `${p.name} Ø${p.diameter} mm ×${p.count}（${p.fit}）`,
        glue: (p: { name: string; glue: string }) => `${p.name}（${p.glue}）`,
      },
      pinFit: { both: '兩側壓配', one: '一側滑配' },
      positions: (p: { n: number }) => `${p.n} 個位置`,
      derived: {
        screwNoLength: (p: { size: string }) => `${p.size} 螺絲：沒有合適的標準長度`,
        screwLength: (p: { size: string; length: number; positions: string }) => `${p.size}×${p.length} mm 螺絲，${p.positions}`,
        magnet: (p: { count: number; positions: string }) => `磁鐵 ${p.count} 顆（${p.positions}）`,
        pinNoLength: (p: { diameter: number }) => `Ø${p.diameter} mm 定位銷：沒有合適的標準長度`,
        pinLength: (p: { diameter: number; length: number; positions: string }) => `Ø${p.diameter}×${p.length} mm 定位銷，${p.positions}`,
        glue: (p: { area: number }) => `接觸面積約 ${p.area} mm²`,
      },
    },
    generate: {
      done: (p: { name: string; id: string }) => `已產生${p.name}（物件 id：${p.id}）。`,
    },
    edit: {
      changed: (p: { changes: string }) => `已修改：${p.changes}`,
    },
    explode: {
      amount: (p: { percent: number }) => `爆炸圖程度設為 ${p.percent}%。`,
      collapsed: '已收回爆炸圖。',
    },
    projectState: {
      noModel: '目前沒有模型。',
      summary: (p: { count: number; label: string; name: string; parts: number; selected: number }) =>
        `工作區有 ${p.count} 個物件。${p.label}${p.name}有 ${p.parts} 個零件，已選取 ${p.selected} 個。`,
      activeLabel: '目前物件',
      objectLabel: '物件',
    },
    select: {
      invalidPart: (p: { id: string }) => `選取的零件不在模型中：${p.id}`,
      selected: (p: { count: number }) => `已選取 ${p.count} 個零件。`,
      cleared: '已取消選取。',
    },
    activeObject: {
      already: (p: { name: string }) => `${p.name}已經是目前物件。`,
      switched: (p: { name: string }) => `已切換到${p.name}。`,
    },
    transform: {
      needValue: '請至少提供 position 或 rotation。',
      moved: (p: { name: string }) => `已移動${p.name}。`,
      movedWithJoints: (p: { name: string; others: number }) => `已移動${p.name}（連同接合的 ${p.others} 個物件）。`,
    },
    removeObject: {
      removed: (p: { name: string; left: number }) => `已移除${p.name}，工作區剩 ${p.left} 個物件。`,
    },
    camera: {
      off: '請先開啟攝影機。',
      shown: '已顯示鏡頭畫面。',
      hidden: '已隱藏鏡頭畫面（手部追蹤持續進行）。',
    },
    material: {
      already: (p: { name: string; material: string }) => `${p.name}的材料已經是${p.material}。`,
      cleared: (p: { name: string }) => `已清除${p.name}的材料設定。`,
      set: (p: { name: string; material: string }) => `已將${p.name}的材料設為${p.material}。`,
    },
    jointTool: {
      created: (p: { a: string; b: string; method: string; moved: string; pulled: string }) =>
        `已建立接合：${p.a} ↔ ${p.b}，建議方式：${p.method}${p.moved}。${p.pulled}尚未確認，請詢問使用者負重與拆裝需求。`,
      movedTo: (p: { name: string }) => `，已將${p.name}連同接合的物件移到貼合位置`,
      unchanged: (p: { title: string }) => `接合沒有變更：${p.title}。`,
      updated: (p: { title: string; method: string; state: string; needs: string }) =>
        `已更新接合：${p.title}，方式：${p.method}，${p.state}，${p.needs}。`,
      confirmed: '已確認',
      notConfirmed: '尚未確認',
      needs: (p: { load: string; disassembly: string }) => `負重 ${p.load}，拆裝 ${p.disassembly}`,
      removed: (p: { a: string; b: string }) => `已移除接合：${p.a} ↔ ${p.b}。`,
      noFieldGiven: '請至少提供一個要修改的欄位。',
    },
    exportKit: {
      opened: (p: { note: string; bought: number; standard: number; problems: string }) =>
        `已開啟匯出視窗：${p.note}，外購件 ${p.bought} 個，標準件 ${p.standard} 項${p.problems}。請使用者按「下載完整套件」。`,
      problems: (p: { count: number }) => `，有 ${p.count} 個問題`,
    },
  },
  en: {
    labels: {
      generateDesign: 'Generate design',
      editDesign: 'Edit design',
      explodeView: 'Exploded view',
      getProjectState: 'Check current state',
      selectParts: 'Select parts',
      setActiveObject: 'Switch object',
      setTransform: 'Move object',
      removeObject: 'Remove object',
      createJoint: 'Create joint',
      updateJoint: 'Update joint',
      removeJoint: 'Remove joint',
      setMaterial: 'Set material',
      prepareExport: 'Prepare export',
      setCameraImage: 'Camera image',
    },
    common: {
      noModel: 'There is no model yet. Generate a design first.',
      unknownObject: (p: { id: string }) => `The workspace has no object with id ${p.id}.`,
      unknownTool: (p: { name: string; tools: string }) => `There is no tool named ${p.name}. Available tools: ${p.tools}.`,
      invalidArgs: (p: { tool: string; reason: string; signature: string }) => `The arguments of tool ${p.tool} are not valid: ${p.reason} Format: ${p.signature}.`,
      argReason: {
        notJson: 'argsJson is not valid JSON.',
        notObject: 'argsJson must be a JSON object.',
        unknownKey: 'It contains an argument this tool does not accept.',
        missingArg: (p: { key: string }) => `Missing argument ${p.key}.`,
        badValue: (p: { key: string }) => `The value of argument ${p.key} is not valid.`,
        badFormat: 'The argument format does not match.',
      },
    },
    joint: {
      load: { light: 'Light', medium: 'Medium', heavy: 'Heavy' },
      disassembly: { never: 'Never', sometimes: 'Sometimes', often: 'Often' },
      unknownNeed: 'Not set',
      side: (p: { object: string; part: string; face: string }) => `${p.object} ${p.part} (${p.face})`,
      unknownPart: (p: { object: string; part: string }) => `The workspace object ${p.object} has no part with id ${p.part}.`,
      method: {
        screw: (p: { name: string; size: string; count: number; side: string }) => `${p.name} ${p.size}×${p.count}, insert on side ${p.side}`,
        pin: (p: { name: string; diameter: number; count: number; fit: string }) => `${p.name} Ø${p.diameter} mm ×${p.count} (${p.fit})`,
        glue: (p: { name: string; glue: string }) => `${p.name} (${p.glue})`,
      },
      pinFit: { both: 'press-fit on both sides', one: 'slide-fit on one side' },
      positions: (p: { n: number }) => `${p.n} ${p.n === 1 ? 'position' : 'positions'}`,
      derived: {
        screwNoLength: (p: { size: string }) => `${p.size} screw: no standard length fits`,
        screwLength: (p: { size: string; length: number; positions: string }) => `${p.size}×${p.length} mm screw, ${p.positions}`,
        magnet: (p: { count: number; positions: string }) => `${p.count} magnets (${p.positions})`,
        pinNoLength: (p: { diameter: number }) => `Ø${p.diameter} mm dowel pin: no standard length fits`,
        pinLength: (p: { diameter: number; length: number; positions: string }) => `Ø${p.diameter}×${p.length} mm dowel pin, ${p.positions}`,
        glue: (p: { area: number }) => `Contact area about ${p.area} mm²`,
      },
    },
    generate: {
      done: (p: { name: string; id: string }) => `Generated ${p.name} (object id: ${p.id}).`,
    },
    edit: {
      changed: (p: { changes: string }) => `Changed: ${p.changes}`,
    },
    explode: {
      amount: (p: { percent: number }) => `Exploded view set to ${p.percent}%.`,
      collapsed: 'Exploded view collapsed.',
    },
    projectState: {
      noModel: 'There is no model yet.',
      summary: (p: { count: number; label: string; name: string; parts: number; selected: number }) =>
        `The workspace has ${p.count} objects. ${p.label} ${p.name} has ${p.parts} parts, ${p.selected} selected.`,
      activeLabel: 'Active object',
      objectLabel: 'Object',
    },
    select: {
      invalidPart: (p: { id: string }) => `The selected part is not in the model: ${p.id}`,
      selected: (p: { count: number }) => `Selected ${p.count} ${p.count === 1 ? 'part' : 'parts'}.`,
      cleared: 'Selection cleared.',
    },
    activeObject: {
      already: (p: { name: string }) => `${p.name} is already the active object.`,
      switched: (p: { name: string }) => `Switched to ${p.name}.`,
    },
    transform: {
      needValue: 'Give at least position or rotation.',
      moved: (p: { name: string }) => `Moved ${p.name}.`,
      movedWithJoints: (p: { name: string; others: number }) => `Moved ${p.name} and the ${p.others} objects joined to it.`,
    },
    removeObject: {
      removed: (p: { name: string; left: number }) => `Removed ${p.name}. The workspace has ${p.left} objects left.`,
    },
    camera: {
      off: 'Turn on the camera first.',
      shown: 'The camera image is shown.',
      hidden: 'The camera image is hidden (hand tracking keeps running).',
    },
    material: {
      already: (p: { name: string; material: string }) => `The material of ${p.name} is already ${p.material}.`,
      cleared: (p: { name: string }) => `Cleared the material setting of ${p.name}.`,
      set: (p: { name: string; material: string }) => `Set the material of ${p.name} to ${p.material}.`,
    },
    jointTool: {
      created: (p: { a: string; b: string; method: string; moved: string; pulled: string }) =>
        `Created the joint: ${p.a} ↔ ${p.b}. Suggested method: ${p.method}${p.moved}. ${p.pulled}Not confirmed yet. Ask the user about the load and how often the parts are taken apart.`,
      movedTo: (p: { name: string }) => `, and moved ${p.name} with the objects joined to it into place`,
      unchanged: (p: { title: string }) => `The joint did not change: ${p.title}.`,
      updated: (p: { title: string; method: string; state: string; needs: string }) =>
        `Updated the joint: ${p.title}. Method: ${p.method}. ${p.state}. ${p.needs}.`,
      confirmed: 'Confirmed',
      notConfirmed: 'Not confirmed yet',
      needs: (p: { load: string; disassembly: string }) => `Load ${p.load}, disassembly ${p.disassembly}`,
      removed: (p: { a: string; b: string }) => `Removed the joint: ${p.a} ↔ ${p.b}.`,
      noFieldGiven: 'Give at least one field to change.',
    },
    exportKit: {
      opened: (p: { note: string; bought: number; standard: number; problems: string }) =>
        `Opened the export dialog: ${p.note}, ${p.bought} bought parts, ${p.standard} standard-part types${p.problems}. Ask the user to press “Download full kit”.`,
      problems: (p: { count: number }) => `, ${p.count} ${p.count === 1 ? 'problem' : 'problems'}`,
    },
  },
});

/** The display name pair of a tool, by its key in the `labels` section. */
export const toolLabel = (key: keyof (typeof TOOL_TEXT)['zh-TW']['labels']): Localized =>
  localized(TOOL_TEXT['zh-TW'].labels[key], TOOL_TEXT.en.labels[key]);
