import { defineText } from '../../shared/i18n/define';
/**
 * Every user-facing string of the voice panel (voice requirements 20 to 35, design section 7). The stray-string scan
 * allows Chinese only under src/i18n/, so the panel and its hook read the strings from here. Messages are keyed by the
 * message codes of src/voice/state.ts, so a missing code is a compile error.
 * The English side is plain English until english-ui reviews the wording.
 */
export const VOICE_TEXT = defineText({
  'zh-TW': {
    toggleStart: '開始語音',
    toggleStop: '停止語音',
    mute: '靜音',
    notice: {
      body: (p: { price: string }) =>
        `開啟語音後，你的聲音會傳給 OpenAI，讓它理解你並回答。OpenAI 依分鐘收費，使用中約每分鐘 ${p.price} 美元。攝影機畫面不會傳送，對話內容也不會儲存。中文語音為實驗性功能。`,
      agree: '同意並開始',
      decline: '先不要',
    },
    states: {
      off: '未開啟',
      asking: '正在確認設定',
      connecting: '連線中',
      listening: '聆聽中',
      speaking: '語音回應中',
      working: '代理處理中',
      waiting: '等待代理空閒',
      muted: '已靜音',
      stopping: '停止中',
    },
    elapsed: (p: { time: string }) => `已開啟 ${p.time}`,
    used: (p: { seconds: number }) => `本次使用 ${p.seconds} 秒`,
    reminder: '你的聲音正傳送給 OpenAI。',
    mic: (p: { name: string }) => `麥克風：${p.name}`,
    micUnknown: '未知裝置',
    micHint: '20 秒內沒有聽到你的聲音。請到瀏覽器的麥克風選單，確認選的是你正在用的麥克風或耳機。',
    capWarning: '約一分鐘後語音會自動結束。',
    transcript: '對話紀錄',
    speaker: {
      user: '你',
      assistant: '語音回應',
    },
    messages: {
      not_configured: '語音需要 OpenAI 金鑰。請在伺服器的設定中加入金鑰，重新啟動後再試。',
      no_access: '這組金鑰的專案目前無法使用 GPT-Live 語音。',
      limit: '語音連線數已達上限，請稍後再試。',
      busy: '語音正忙，請稍後再試。',
      mic_denied: '麥克風權限被拒絕。請在瀏覽器允許使用麥克風，然後再按一次。',
      mic_missing: '找不到可用的麥克風。請接上麥克風或耳機後再試。',
      unsupported: '這個瀏覽器無法使用語音功能。',
      connect_timeout: '語音連線逾時，請再試一次。',
      unavailable: '無法開始語音，請檢查網路與伺服器後再試。',
      connection_lost: '語音連線已中斷，對話紀錄保留。',
      service_error: '語音服務回報了錯誤。',
      stopped_idle: (p: { minutes: number }) => `${p.minutes} 分鐘沒有人說話，語音已自動停止。`,
      stopped_cap: (p: { minutes: number }) => `已達 ${p.minutes} 分鐘上限，語音已停止。`,
      run_cancelled: '語音停止時，進行中的代理工作已取消。已套用的變更保留，可用「復原」還原。',
    },
  },
  en: {
    toggleStart: 'Start voice',
    toggleStop: 'Stop voice',
    mute: 'Mute',
    notice: {
      body: p =>
        `While voice is on, your voice is sent to OpenAI so it can understand you and answer. OpenAI bills voice by the minute, about $${p.price} a minute while active. Your camera image is never sent, and the conversation is not saved. Chinese voice is experimental.`,
      agree: 'Agree and start',
      decline: 'Not now',
    },
    states: {
      off: 'Off',
      asking: 'Checking setup',
      connecting: 'Connecting',
      listening: 'Listening',
      speaking: 'Speaking',
      working: 'Agent working',
      waiting: 'Waiting for the agent',
      muted: 'Muted',
      stopping: 'Stopping',
    },
    elapsed: p => `On for ${p.time}`,
    used: p => `Used ${p.seconds} seconds`,
    reminder: 'Your voice is being sent to OpenAI.',
    mic: p => `Microphone: ${p.name}`,
    micUnknown: 'unknown device',
    micHint: 'No speech has been heard for 20 seconds. Check in the browser that the microphone or headset you are using is the one selected.',
    capWarning: 'Voice ends in about a minute.',
    transcript: 'Transcript',
    speaker: {
      user: 'You',
      assistant: 'Voice reply',
    },
    messages: {
      not_configured: 'Voice needs an OpenAI key in the server settings. Add it, restart the app, and try again.',
      no_access: "This key's project cannot use GPT-Live voice yet.",
      limit: 'Voice has reached its connection limit. Try again in a moment.',
      busy: 'Voice is busy. Try again in a moment.',
      mic_denied: 'The microphone is blocked. Allow it in the browser, then press again.',
      mic_missing: 'No usable microphone was found. Connect one and try again.',
      unsupported: 'This browser cannot run voice.',
      connect_timeout: 'Voice did not connect in time. Try again.',
      unavailable: 'Voice could not start. Check the network and the server, then try again.',
      connection_lost: 'The voice connection was lost. The transcript stays.',
      service_error: 'The voice service reported an error.',
      stopped_idle: p => `Nothing was said for ${p.minutes} minutes, so voice stopped.`,
      stopped_cap: p => `Voice reached its ${p.minutes}-minute limit and stopped.`,
      run_cancelled: 'Stopping voice cancelled the agent work in progress. Changes already applied stay; Undo can revert them.',
    },
  },
});
