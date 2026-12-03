import type { FitClass, FitSummary, Measured, ScaleSource } from '../body';
import { classRuns } from '../fit';
import { CLASS_CHARS } from '../fit-constants';
import { formatMm } from '../fit-text';
import { defineText } from './define';
import { quote } from './format';
import type { Lang } from './lang';

/**
 * User-facing text of the body-fit panel, the measure steps, the card calibration and the tape input (body-fit Task 3),
 * in both languages (english-ui R58). Every new string of this task lives here; `shared/fit-text.ts` keeps the older
 * Traditional Chinese helpers of Task 1 and is not extended. The English side is plain English where the wording is not final.
 *
 * Function leaves take one flat object of strings, numbers or booleans, as the table test needs.
 */
export const FIT_UI = defineText({
  'zh-TW': {
    panel: {
      title: '試戴量測',
      object: '物件',
      noObject: '沒有物件',
      side: '戴在',
      sideLeft: '左手',
      sideRight: '右手',
      sideNone: '尚未偵測到手',
      end: '結束試戴',
      note: '量測值只留在這個瀏覽器分頁，關閉攝影機就清除。',
      toggle: '試戴',
      stageLabel: '試戴',
      needObject: '請先建立或載入一個物件。',
    },
    status: {
      off: '正在開啟攝影機。',
      loading: '正在載入手部追蹤模型（第一次約 20–30 秒）。',
      searching: '讓手掌和手腕入鏡；手肘也入鏡時，前臂方向更準。',
      tracking: '已戴上。試著翻掌或移動前臂。',
      noObject: '已追蹤到手臂。請建立或載入一個物件來試戴。',
      'load-error': '無法載入手部追蹤模型。請確認網路連線，結束後重新開啟試戴。',
      'track-error': '視訊追蹤已中斷。請結束後重新開啟試戴。',
    },
    wear: {
      sideHeading: '戴在哪隻手',
      sideLeftButton: '戴在左手',
      sideRightButton: '戴在右手',
      sideAuto: '自動偵測',
      objectHeading: '穿戴的物件',
      objectLabel: '改戴其他物件',
      ringHeading: '環形零件',
      ringLabel: '環形零件',
      ringAuto: '自動選擇',
      ringByPart: (p: { name: string }) => `依零件「${p.name}」的環形定位`,
      ringByBody: '依物件外形定位',
      ringAxisX: '以 X 軸定位',
      ringAxisY: '以 Y 軸定位',
      ringAxisZ: '以 Z 軸定位',
      closureHeading: '開合方式',
      closureClosed: '封閉',
      closureOpen: '開口',
      closureClasp: '有扣環或可打開',
      closureDisabled: '這個物件沒有環繞手腕的部分。',
      placementHeading: '位置與傾斜',
      slide: '位置',
      tilt: '傾斜',
      roll: '轉動',
      increase: (p: { name: string }) => `${p.name} 增加`,
      decrease: (p: { name: string }) => `${p.name} 減少`,
      reset: '回到預設位置',
      badgeSlide: (p: { value: string }) => `調整位置 ${p.value} mm`,
      badgeTilt: (p: { value: string }) => `調整傾斜 ${p.value}°`,
      badgeRoll: (p: { value: string }) => `轉動 ${p.value}°`,
      handHint: '用另一隻手捏住物件拖曳：沿著手臂拖曳是移動，橫過手臂是傾斜；握拳像轉旋鈕可轉動。',
    },
    numbers: {
      heading: '貼合結果',
      notMeasured: '尚未量測手腕',
      stateLabel: '貼合狀態',
      inner: (p: { inner: string; wrist: string; spare: string }) => `內圍 ${p.inner} mm · 手腕 ${p.wrist}· 餘量 ${p.spare} mm`,
      opening: (p: { deg: string; side: string }) => `開口 ${p.deg}°（${p.side}）`,
      tightest: (p: { mm: string; side: string }) => `最緊 ${p.mm} mm（${p.side}）`,
      loosest: (p: { mm: string; side: string }) => `最鬆 ${p.mm} mm（${p.side}）`,
      range: (p: { cls: string; side: string; from: string; to: string }) => `${p.cls}：${p.side} ${p.from}°–${p.to}°`,
      noRing: '這個物件沒有環繞手腕的部分，只顯示位置。',
      cannotPass: '封閉手環的內圍小於手掌最寬處，戴不進去。可加大內圍或改成有扣環。',
      state: {
        fits: '合適',
        presses: '壓迫',
        loose: '偏鬆',
        mixed: '部分壓迫、部分偏鬆',
        'cannot-pass': '套不過手掌',
        open: '開口',
        'no-ring': '沒有環',
      },
      classFits: '合適',
      classPresses: '壓迫',
      classLoose: '偏鬆',
      sideBack: '手背側',
      sideThumb: '拇指側',
      sidePalm: '掌心側',
      sidePinky: '小指側',
      sizeButton: '調整為合適尺寸',
      sizeNoMeasure: '先量測手腕，才能調整尺寸。',
      sizeNeedsAi: '這個形狀請交給 AI 調整。',
      sizeHint: '這個形狀不能直接改尺寸。請在代理面板說「幫我把手環調整成適合我的手腕」。',
      sized: '已調整為合適尺寸，可按「復原」回到上一步。',
      sizeAlready: '環已經是合適的尺寸，沒有變更。',
      sizeFailed: '調整失敗，未套用任何變更。',
      cardHeading: '代理的貼合結果',
      cardBefore: '調整前',
      cardAfter: '調整後',
      cardNotApplied: '未套用',
    },
    dial: {
      label: '手腕與環的貼合圖（沿著手臂看）',
      wrist: '手腕截面',
    },
    debug: {
      line: (p: { fps: string; fpsMedian: string; fpsMin: string; seg: string; interval: string; age: string; lag: string; occlusion: string; light: string; source: string; k: string; spread: string; jitter: string; fitMs: string; mainMs: string; extraMs: string }) =>
        `追蹤 ${p.fps} fps（中位數 ${p.fpsMedian}、最低 ${p.fpsMin}）· 分割 ${p.seg} ms／間隔 ${p.interval} ms · 遮罩 ${p.age} ms 前（拍攝到收到 ${p.lag} ms，${p.occlusion}）· 光線 ${p.light} · 來源 ${p.source}，k ${p.k} · 比例誤差 ${p.spread}% · 抖動 ${p.jitter} mm · 貼合計算 ${p.fitMs} ms · 主執行緒 ${p.mainMs} ms（額外繪製 ${p.extraMs} ms）`,
      burst: (p: { min: string }) => `量測期間最低 ${p.min} fps`,
      record: '開始記錄',
      stop: '停止並下載',
      recording: (p: { frames: string }) => `記錄中：${p.frames} 幀`,
    },
    source: {
      heading: '尺寸來源',
      current: (p: { source: string }) => `目前：${p.source}`,
      estimate: '相機估計',
      card: '卡片校正',
      tape: '捲尺',
      none: '尚未量測',
    },
    measure: {
      heading: '量手腕',
      width: { button: '量寬度', title: '第 1 步：寬度', instruction: '手掌朝向鏡頭，手腕放鬆，保持不動。' },
      thickness: { button: '量厚度', title: '第 2 步：厚度', instruction: '把手腕轉 90°，讓拇指朝上。' },
      passage: { button: '量手掌最寬處', title: '第 3 步：手掌最寬處', instruction: '把拇指收向小指，手掌朝向鏡頭。', note: '只有封閉的手環需要這一步。', skipped: '這個物件不是封閉的手環，不需要這一步。' },
      stop: '停止量測',
      again: '重新量測',
      progress: (p: { n: number; total: number }) => `已記錄 ${p.n} / ${p.total} 幀`,
      reason: {
        noHand: '請把手放進鏡頭。',
        palm: '請把手掌正對鏡頭',
        thumbUp: '請把手腕轉成拇指朝上',
        flat: '請把手臂放平，和螢幕平行',
        still: '請保持不動',
        noMask: '看不到手腕輪廓，請讓手腕完整入鏡並保持不動。',
      },
      unstable: '量測不穩定，請保持不動再試一次。',
      segmenterLoading: '正在載入量測模型…',
      segmenterError: '量測模型無法載入，請改用捲尺輸入。',
      cpu: '目前使用 CPU，遮擋與量測會比較慢。',
      result: (p: { width: string; thickness: string; circumference: string }) => `寬 ${p.width} · 厚 ${p.thickness} · 周長 ${p.circumference}`,
      passageResult: (p: { value: string }) => `手掌最寬處 ${p.value}`,
      thicknessAssumed: '厚度依一般比例估計',
      done: '量測完成',
    },
    card: {
      heading: '卡片校正',
      start: '開始校正',
      needHand: '請先把手放進鏡頭。',
      instruction: '把一張信用卡大小的卡片平貼在手腕背面，長邊沿著手臂，對齊框線。',
      holdStill: '卡片放好後請保持不動，畫面會自動定格。',
      frozenHelp: '已定格。請拖曳四條邊對齊卡片，也可以用 Tab 選邊、方向鍵微調 1 px。',
      noEdges: '沒有自動找到卡片邊緣，請手動拖曳四條邊對齊卡片。',
      rejected: '卡片尺寸量起來不合理，請讓卡片平貼並正對鏡頭後重拍。',
      confirm: '確認',
      retake: '重拍',
      cancel: '取消校正',
      clear: '清除校正',
      guideLabel: '卡片校正框',
      frozenLabel: '定格畫面',
      edgeTop: '卡片上緣',
      edgeBottom: '卡片下緣',
      edgeLeft: '卡片左緣',
      edgeRight: '卡片右緣',
      biggerBy: (p: { percent: number }) => `校正完成：相機估計原本偏大 ${p.percent}%。`,
      smallerBy: (p: { percent: number }) => `校正完成：相機估計原本偏小 ${p.percent}%。`,
      same: '校正完成：相機估計與卡片相符。',
    },
    tape: {
      heading: '捲尺輸入',
      circumference: '手腕周長',
      width: '手腕寬度（選填）',
      thickness: '手腕厚度（選填）',
      unit: '單位',
      clear: '清除捲尺值',
      range: (p: { min: number; max: number }) => `請輸入 ${p.min}–${p.max} mm 之間的數值。`,
      inconsistent: '寬度（或厚度）與周長對不起來，請檢查輸入的數值。',
      same: '相機與捲尺相同',
      smaller: (p: { mm: string; percent: string }) => `相機偏小 ${p.mm} mm（${p.percent}%）`,
      bigger: (p: { mm: string; percent: string }) => `相機偏大 ${p.mm} mm（${p.percent}%）`,
      errorLine: (p: { source: string; camera: string; tape: string; verdict: string }) => `${p.source} ${p.camera} mm，捲尺 ${p.tape} mm，${p.verdict}`,
    },
    clearance: {
      heading: '餘量',
      help: '餘量是在手腕周長之外多留的長度。',
      snug: '貼合',
      comfort: '舒適',
      loose: '寬鬆',
      custom: '自訂',
      customLabel: '自訂餘量（mm）',
      value: (p: { mm: string }) => `${p.mm} mm`,
    },
  },
  en: {
    panel: {
      title: 'Try-on and measuring',
      object: 'Object',
      noObject: 'No object',
      side: 'Worn on',
      sideLeft: 'left hand',
      sideRight: 'right hand',
      sideNone: 'no hand detected yet',
      end: 'Stop try-on',
      note: 'Measurements stay in this browser tab and are cleared when the camera turns off.',
      toggle: 'Try on',
      stageLabel: 'Try-on',
      needObject: 'Create or load an object first.',
    },
    status: {
      off: 'Turning the camera on.',
      loading: 'Loading the hand tracking model (about 20 to 30 seconds the first time).',
      searching: 'Show your palm and wrist to the camera. The forearm direction is more accurate when the elbow is in view too.',
      tracking: 'Worn. Try turning your palm or moving your forearm.',
      noObject: 'The arm is tracked. Create or load an object to try it on.',
      'load-error': 'The hand tracking model could not load. Check the network connection, stop the try-on and start it again.',
      'track-error': 'Video tracking stopped. Stop the try-on and start it again.',
    },
    wear: {
      sideHeading: 'Which hand',
      sideLeftButton: 'Wear on left hand',
      sideRightButton: 'Wear on right hand',
      sideAuto: 'Detect automatically',
      objectHeading: 'Worn object',
      objectLabel: 'Wear another object',
      ringHeading: 'Ring part',
      ringLabel: 'Ring part',
      ringAuto: 'Choose automatically',
      ringByPart: (p: { name: string }) => `Placed by the ring of the part "${p.name}"`,
      ringByBody: 'Placed by the shape of the object',
      ringAxisX: 'Place by the X axis',
      ringAxisY: 'Place by the Y axis',
      ringAxisZ: 'Place by the Z axis',
      closureHeading: 'Opening',
      closureClosed: 'Closed',
      closureOpen: 'Open',
      closureClasp: 'Has a clasp or opens',
      closureDisabled: 'This object has no part that goes around the wrist.',
      placementHeading: 'Position and tilt',
      slide: 'Position',
      tilt: 'Tilt',
      roll: 'Turn',
      increase: (p: { name: string }) => `${p.name} up`,
      decrease: (p: { name: string }) => `${p.name} down`,
      reset: 'Back to the default position',
      badgeSlide: (p: { value: string }) => `Adjusting position ${p.value} mm`,
      badgeTilt: (p: { value: string }) => `Adjusting tilt ${p.value}°`,
      badgeRoll: (p: { value: string }) => `Turning ${p.value}°`,
      handHint: 'Pinch the object with your other hand and drag: along the arm slides it, across the arm tilts it. A fist twisted like a knob turns it.',
    },
    numbers: {
      heading: 'Fit result',
      notMeasured: 'The wrist is not measured yet',
      stateLabel: 'Fit state',
      inner: (p: { inner: string; wrist: string; spare: string }) => `Inside ${p.inner} mm · wrist ${p.wrist} · spare ${p.spare} mm`,
      opening: (p: { deg: string; side: string }) => `Opening ${p.deg}° (${p.side})`,
      tightest: (p: { mm: string; side: string }) => `Tightest ${p.mm} mm (${p.side})`,
      loosest: (p: { mm: string; side: string }) => `Loosest ${p.mm} mm (${p.side})`,
      range: (p: { cls: string; side: string; from: string; to: string }) => `${p.cls}: ${p.side} ${p.from}°–${p.to}°`,
      noRing: 'This object has no part that goes around the wrist, so only its position is shown.',
      cannotPass: 'The inside of a closed bracelet is smaller than the widest part of the hand, so it cannot go on. Make the inside bigger or give it a clasp.',
      state: {
        fits: 'Fits',
        presses: 'Presses',
        loose: 'Loose',
        mixed: 'Presses in places, loose in others',
        'cannot-pass': 'Cannot pass the hand',
        open: 'Open',
        'no-ring': 'No ring',
      },
      classFits: 'Fits',
      classPresses: 'Presses',
      classLoose: 'Loose',
      sideBack: 'back of the hand',
      sideThumb: 'thumb side',
      sidePalm: 'palm side',
      sidePinky: 'little-finger side',
      sizeButton: 'Resize to fit',
      sizeNoMeasure: 'Measure the wrist first, then the size can be adjusted.',
      sizeNeedsAi: 'Ask the AI to resize this shape.',
      sizeHint: 'This shape cannot be resized directly. Ask the agent panel, for example: "make this bracelet fit my wrist".',
      sized: 'Resized to fit. Undo goes back one step.',
      sizeAlready: 'The ring is already the right size. Nothing changed.',
      sizeFailed: 'The resize failed. Nothing was applied.',
      cardHeading: 'Agent fit result',
      cardBefore: 'Before',
      cardAfter: 'After',
      cardNotApplied: 'Not applied',
    },
    dial: {
      label: 'Fit of the ring on the wrist, seen along the arm',
      wrist: 'Wrist section',
    },
    debug: {
      line: (p: { fps: string; fpsMedian: string; fpsMin: string; seg: string; interval: string; age: string; lag: string; occlusion: string; light: string; source: string; k: string; spread: string; jitter: string; fitMs: string; mainMs: string; extraMs: string }) =>
        `tracking ${p.fps} fps (median ${p.fpsMedian}, min ${p.fpsMin}) · segmenter ${p.seg} ms / every ${p.interval} ms · mask ${p.age} ms old (capture to arrival ${p.lag} ms, ${p.occlusion}) · light ${p.light} · source ${p.source}, k ${p.k} · scale spread ${p.spread}% · jitter ${p.jitter} mm · fit ${p.fitMs} ms · main thread ${p.mainMs} ms (extra passes ${p.extraMs} ms)`,
      burst: (p: { min: string }) => `lowest during measuring ${p.min} fps`,
      record: 'Start recording',
      stop: 'Stop and download',
      recording: (p: { frames: string }) => `Recording: ${p.frames} frames`,
    },
    source: {
      heading: 'Size source',
      current: (p: { source: string }) => `Current: ${p.source}`,
      estimate: 'Camera estimate',
      card: 'Card calibration',
      tape: 'Tape measure',
      none: 'Not measured yet',
    },
    measure: {
      heading: 'Measure the wrist',
      width: { button: 'Measure width', title: 'Step 1: width', instruction: 'Face your palm to the camera, relax the wrist and hold still.' },
      thickness: { button: 'Measure thickness', title: 'Step 2: thickness', instruction: 'Turn the wrist 90° so the thumb points up.' },
      passage: { button: 'Measure widest hand', title: 'Step 3: widest part of the hand', instruction: 'Fold the thumb toward the little finger, palm to the camera.', note: 'Only a closed ring needs this step.', skipped: 'This object is not a closed ring, so this step is not needed.' },
      stop: 'Stop measuring',
      again: 'Measure again',
      progress: (p: { n: number; total: number }) => `Recorded ${p.n} of ${p.total} frames`,
      reason: {
        noHand: 'Put your hand in front of the camera.',
        palm: 'Face your palm to the camera.',
        thumbUp: 'Turn the wrist so the thumb points up.',
        flat: 'Lay the arm flat, parallel to the screen.',
        still: 'Hold still.',
        noMask: 'The wrist outline is not visible. Keep the whole wrist in view and hold still.',
      },
      unstable: 'The measurement was not steady. Hold still and try again.',
      segmenterLoading: 'Loading the measuring model…',
      segmenterError: 'The measuring model could not load. Use the tape measure input instead.',
      cpu: 'Running on the CPU: occlusion and measuring will be slower.',
      result: (p: { width: string; thickness: string; circumference: string }) => `Width ${p.width} · thickness ${p.thickness} · circumference ${p.circumference}`,
      passageResult: (p: { value: string }) => `Widest part of the hand ${p.value}`,
      thicknessAssumed: 'Thickness assumed from a typical ratio',
      done: 'Measurement done',
    },
    card: {
      heading: 'Card calibration',
      start: 'Start calibration',
      needHand: 'Put your hand in front of the camera first.',
      instruction: 'Lay a credit-card-sized card flat on the back of the wrist, long edge along the arm, and match the frame.',
      holdStill: 'Hold still once the card is in place. The picture freezes by itself.',
      frozenHelp: 'Frozen. Drag the four edges onto the card, or press Tab to pick an edge and the arrow keys to move it by 1 px.',
      noEdges: 'The card edges were not found automatically. Drag the four edges onto the card by hand.',
      rejected: 'The card measures an unlikely size. Hold the card flat and square to the camera and retake.',
      confirm: 'Confirm',
      retake: 'Retake',
      cancel: 'Cancel calibration',
      clear: 'Clear calibration',
      guideLabel: 'Card calibration frame',
      frozenLabel: 'Frozen picture',
      edgeTop: 'Card top edge',
      edgeBottom: 'Card bottom edge',
      edgeLeft: 'Card left edge',
      edgeRight: 'Card right edge',
      biggerBy: (p: { percent: number }) => `Calibrated: the camera estimate was ${p.percent}% too large.`,
      smallerBy: (p: { percent: number }) => `Calibrated: the camera estimate was ${p.percent}% too small.`,
      same: 'Calibrated: the camera estimate matches the card.',
    },
    tape: {
      heading: 'Tape measure input',
      circumference: 'Wrist circumference',
      width: 'Wrist width (optional)',
      thickness: 'Wrist thickness (optional)',
      unit: 'Unit',
      clear: 'Clear tape values',
      range: (p: { min: number; max: number }) => `Enter a value between ${p.min} and ${p.max} mm.`,
      inconsistent: 'The width (or thickness) does not fit the circumference. Check the values.',
      same: 'camera and tape agree',
      smaller: (p: { mm: string; percent: string }) => `camera is ${p.mm} mm too small (${p.percent}%)`,
      bigger: (p: { mm: string; percent: string }) => `camera is ${p.mm} mm too large (${p.percent}%)`,
      errorLine: (p: { source: string; camera: string; tape: string; verdict: string }) => `${p.source} ${p.camera} mm, tape ${p.tape} mm, ${p.verdict}`,
    },
    clearance: {
      heading: 'Clearance',
      help: 'Clearance is the extra length left around the wrist circumference.',
      snug: 'Snug',
      comfort: 'Comfort',
      loose: 'Loose',
      custom: 'Custom',
      customLabel: 'Custom clearance (mm)',
      value: (p: { mm: string }) => `${p.mm} mm`,
    },
  },
});

const CLASS_OF_CHAR: Record<string, FitClass> = { [CLASS_CHARS.fits]: 'fits', [CLASS_CHARS.presses]: 'presses', [CLASS_CHARS.loose]: 'loose' };

/** The side of the wrist for a body angle: 0 back of the hand, 90 thumb side, 180 palm side, 270 little-finger side (R54). */
export function sideName(lang: Lang, angleDeg: number): string {
  const text = FIT_UI[lang].numbers;
  const angle = ((angleDeg % 360) + 360) % 360;
  if (angle < 45 || angle >= 315) return text.sideBack;
  if (angle < 135) return text.sideThumb;
  if (angle < 225) return text.sidePalm;
  return text.sidePinky;
}

/** The class of a fit in `lang`. */
export function className(lang: Lang, cls: FitClass): string {
  const text = FIT_UI[lang].numbers;
  return cls === 'fits' ? text.classFits : cls === 'presses' ? text.classPresses : text.classLoose;
}

/** The angle ranges of every class of a summary, worst first: presses, loose, fits (R54), as `壓迫：拇指側 60°–110°`. */
export function rangeLines(lang: Lang, summary: FitSummary): string[] {
  const order: FitClass[] = ['presses', 'loose', 'fits'];
  const runs = classRuns(summary.classes);
  return order.flatMap(cls => runs.filter(run => CLASS_OF_CHAR[run.cls] === cls).map(run => FIT_UI[lang].numbers.range({
    cls: className(lang, cls), side: sideName(lang, run.midDeg), from: formatMm(run.fromDeg), to: formatMm(run.toDeg),
  })));
}

/**
 * The numbers of R54 as lines: inner perimeter with the wrist and the spare (or the opening, or the notice of an object
 * without a ring), the tightest and the loosest point, and the class ranges. Each number carries its source (R8).
 */
export function summaryLines(lang: Lang, summary: FitSummary): string[] {
  const text = FIT_UI[lang].numbers;
  if (summary.state === 'no-ring') return [text.noRing];
  const lines: string[] = [];
  if (summary.openingDeg !== null && summary.openingAtDeg !== null) lines.push(text.opening({ deg: formatMm(summary.openingDeg), side: sideName(lang, summary.openingAtDeg) }));
  else if (summary.innerMm !== null) lines.push(text.inner({ inner: formatMm(summary.innerMm), wrist: measuredText(lang, summary.wrist), spare: formatMm(summary.spareMm ?? 0) }));
  if (summary.state === 'cannot-pass') lines.push(text.cannotPass);
  else {
    lines.push(
      text.tightest({ mm: formatMm(summary.minGap.mm), side: sideName(lang, summary.minGap.angleDeg) }),
      text.loosest({ mm: formatMm(summary.maxGap.mm), side: sideName(lang, summary.maxGap.angleDeg) }),
      ...rangeLines(lang, summary),
    );
  }
  return lines;
}

/** The text of the state of a summary (R51): 合適, 壓迫, 偏鬆 or one of the combined states. */
export const stateText = (lang: Lang, state: FitSummary['state']): string => FIT_UI[lang].numbers.state[state];

/** The badge next to the object while a hand adjusts it (R40): `調整位置 +12 mm`, `調整傾斜 8°`, `轉動 30°`. */
export function badgeText(lang: Lang, kind: 'slide' | 'tilt' | 'roll', value: number): string {
  const text = FIT_UI[lang].wear;
  const shown = `${value > 0 ? '+' : ''}${formatMm(value)}`;
  return kind === 'slide' ? text.badgeSlide({ value: shown }) : kind === 'tilt' ? text.badgeTilt({ value: shown }) : text.badgeRoll({ value: shown });
}

/** The name of a scale source in `lang`. */
export const sourceName = (lang: Lang, source: ScaleSource): string => FIT_UI[lang].source[source];

/** A length with its spread but no source: `58 mm`, `58 mm ± 1.2 mm`. */
export function lengthText(value: Measured): string {
  return `${formatMm(value.mm)} mm${value.spreadMm === null ? '' : ` ± ${formatMm(value.spreadMm)} mm`}`;
}

/** A number with its source (R8) and, for camera values, its spread (R73): `155 mm ± 1.2 mm（相機估計）` or `165 mm (tape measure)`. */
export function measuredText(lang: Lang, value: Measured): string {
  const source = sourceName(lang, value.source);
  return lang === 'en' ? `${lengthText(value)} (${source})` : `${lengthText(value)}（${source}）`;
}

/** The camera estimate against the tape (R27, R111): `相機估計 155 mm，捲尺 165 mm，相機偏小 10 mm（6.1%）`. */
export function cameraErrorText(lang: Lang, cameraMm: number, tapeMm: number, cameraSource: ScaleSource): string {
  const text = FIT_UI[lang].tape;
  const difference = cameraMm - tapeMm;
  const percent = tapeMm > 0 ? (Math.abs(difference) / tapeMm * 100).toFixed(1) : '0.0';
  const mm = formatMm(Math.abs(difference));
  const verdict = Number(mm) === 0 ? text.same : difference < 0 ? text.smaller({ mm, percent }) : text.bigger({ mm, percent });
  return text.errorLine({ source: sourceName(lang, cameraSource), camera: formatMm(cameraMm), tape: formatMm(tapeMm), verdict });
}

/**
 * The texts of the older `shared/fit-text.ts` exports (english-ui R13, R53). Those exports keep their names and
 * their Chinese output as wrappers over this table; `fit-text.ts` reads it only inside functions, because this file
 * imports `formatMm` from `fit-text.ts`. Parameters are flat strings, so the sample test can run every leaf.
 */
export const FIT_MESSAGES = defineText({
  'zh-TW': {
    source: { estimate: '相機估計', card: '卡片校正', tape: '捲尺' },
    side: { back: '手背側', thumb: '拇指側', palm: '掌心側', little: '小指側' },
    classes: { fits: '合適', presses: '壓迫', loose: '偏鬆' },
    clearance: { snug: '貼合', comfort: '舒適', loose: '寬鬆', custom: '自訂' },
    closure: { closed: '封閉', open: '開口', clasp: '有扣環或可打開' },
    direction: { small: '偏小', large: '偏大' },
    measured: (p: { value: string; spread: string; source: string }) => `${p.value} mm${p.spread}（${p.source}）`,
    thicknessAssumed: '厚度依一般比例估計',
    tapeRange: (p: { min: string; max: string }) => `請輸入 ${p.min}–${p.max} mm 之間的數值。`,
    tapeInconsistent: '寬度（或厚度）與周長對不起來，請檢查輸入的數值。',
    wristResult: (p: { width: string; thickness: string; circumference: string }) => `寬 ${p.width} mm · 厚 ${p.thickness} mm · 周長 ${p.circumference}`,
    cameraError: (p: { source: string; camera: string; tape: string; verdict: string }) => `${p.source} ${p.camera} mm，捲尺 ${p.tape} mm，${p.verdict}`,
    cameraSame: '相機與捲尺相同',
    cameraOff: (p: { direction: string; diff: string; percent: string }) => `相機${p.direction} ${p.diff} mm（${p.percent}%）`,
    closureTitle: '開合方式',
    cannotPass: '封閉手環的內圍小於手掌最寬處，戴不進去。可加大內圍或改成有扣環。',
    cannotPassState: '套不過手掌',
    axisBlocked: '環內有零件擋住',
    noRing: '這個物件沒有環繞手腕的部分，只顯示位置。',
    inner: (p: { inner: string; wrist: string; spare: string }) => `內圍 ${p.inner} mm · 手腕 ${p.wrist}· 餘量 ${p.spare} mm`,
    opening: (p: { deg: string; side: string }) => `開口 ${p.deg}°（${p.side}）`,
    tightest: (p: { mm: string; side: string }) => `最緊 ${p.mm} mm（${p.side}）`,
    loosest: (p: { mm: string; side: string }) => `最鬆 ${p.mm} mm（${p.side}）`,
    range: (p: { cls: string; side: string; from: string; to: string }) => `${p.cls}：${p.side} ${p.from}°–${p.to}°`,
    noMeasurement: '還沒有手腕尺寸。請先在試戴面板量測手腕或輸入捲尺數值。',
    noRingToFit: '找不到可以環繞手腕的零件。請先指定環形零件，或讓物件有一個環。',
    fitOutOfRange: '調整後的尺寸超出零件的限制。請換一個環形零件、縮小餘量，或請 AI 調整。',
    resizeRound: '環的方向不是正對手腕，已改成圓形內圈。',
    jointNotFollowed: '接合的物件沒有跟著移動，請檢查接合位置。',
    resizeExplanation: (p: { part: string }) => `調整環形零件「${p.part}」的內圍以符合手腕。`,
    resizeButton: '調整為合適尺寸',
    resizeNeedsAi: '這個形狀請交給 AI 調整。',
    listSeparator: '；',
    fitResult: {
      adjustedInner: (p: { inner: string; wrist: string; spare: string; preset: string }) => `已調整：內圍 ${p.inner} mm，手腕 ${p.wrist}，餘量 ${p.spare} mm（${p.preset}）。`,
      adjustedOpening: (p: { opening: string; wrist: string }) => `已調整：${p.opening}，手腕 ${p.wrist}。`,
      allFit: '全部角度合適。',
      someProblems: (p: { problems: string }) => `還有地方不合適（${p.problems}）。可以再試一次。`,
    },
  },
  en: {
    source: { estimate: 'camera estimate', card: 'card calibration', tape: 'tape measure' },
    side: { back: 'back of the hand', thumb: 'thumb side', palm: 'palm side', little: 'little-finger side' },
    classes: { fits: 'fits', presses: 'presses', loose: 'loose' },
    clearance: { snug: 'snug', comfort: 'comfortable', loose: 'loose', custom: 'custom' },
    closure: { closed: 'closed', open: 'open', clasp: 'has a clasp or opens' },
    direction: { small: 'smaller', large: 'larger' },
    measured: p => `${p.value} mm${p.spread} (${p.source})`,
    thicknessAssumed: 'Thickness is estimated from typical proportions.',
    tapeRange: p => `Enter a value between ${p.min} and ${p.max} mm.`,
    tapeInconsistent: 'The width (or thickness) does not match the circumference. Check the values you entered.',
    wristResult: p => `Width ${p.width} mm · thickness ${p.thickness} mm · circumference ${p.circumference}`,
    cameraError: p => `${p.source} ${p.camera} mm, tape ${p.tape} mm, ${p.verdict}`,
    cameraSame: 'The camera and the tape agree',
    cameraOff: p => `The camera reads ${p.direction} by ${p.diff} mm (${p.percent}%)`,
    closureTitle: 'Closure',
    cannotPass: 'A closed bracelet has an inside smaller than the widest part of the hand, so it cannot go on. Make the inside bigger or use a clasp.',
    cannotPassState: "Won't pass over the hand",
    axisBlocked: 'A part inside the ring is in the way',
    noRing: 'This object has no part that goes around the wrist. Only its position is shown.',
    inner: p => `Inside ${p.inner} mm · wrist ${p.wrist} · spare ${p.spare} mm`,
    opening: p => `Opening ${p.deg}° (${p.side})`,
    tightest: p => `Tightest ${p.mm} mm (${p.side})`,
    loosest: p => `Loosest ${p.mm} mm (${p.side})`,
    range: p => `${p.cls}: ${p.side} ${p.from}°–${p.to}°`,
    noMeasurement: 'No wrist size yet. Measure the wrist in the try-on panel, or enter a tape value.',
    noRingToFit: 'No part goes around the wrist. Set a ring part first, or give the object a ring.',
    fitOutOfRange: 'The adjusted size is outside the limits of the part. Try another ring part, reduce the spare, or ask the AI to adjust.',
    resizeRound: 'The ring does not face the wrist, so its inside was changed to a round opening.',
    jointNotFollowed: 'The joined object did not move with it. Check the joint position.',
    resizeExplanation: p => `Adjust the inside of the ring part ${quote('en', p.part)} to fit the wrist.`,
    resizeButton: 'Resize to fit',
    resizeNeedsAi: 'Ask the AI to resize this shape.',
    listSeparator: '; ',
    fitResult: {
      adjustedInner: p => `Adjusted: inside ${p.inner} mm, wrist ${p.wrist}, spare ${p.spare} mm (${p.preset}).`,
      adjustedOpening: p => `Adjusted: ${p.opening}, wrist ${p.wrist}.`,
      allFit: 'All angles fit.',
      someProblems: p => `Some places do not fit (${p.problems}). You can try again.`,
    },
  },
});
