import { defineText } from '../../shared/i18n/define';

/**
 * One sentence per voice route error code (voice requirement 9, requirement 47). The sentences name
 * no setting, no provider and no input. The route sends the sentence for the request language.
 */
export const VOICE_ERRORS = defineText({
  'zh-TW': {
    VOICE_NOT_CONFIGURED: '語音功能尚未設定，請管理者完成設定後再試。',
    VOICE_NO_ACCESS: '目前的帳戶無法使用語音功能，請確認帳戶權限後再試。',
    VOICE_LIMIT: '語音服務目前使用人數或用量已達上限，請稍後再試。',
    VOICE_BUSY: '語音連線請求太頻繁，請稍候一會兒再試。',
    VOICE_UNAVAILABLE: '語音服務暫時無法連線，請稍後再試。',
    INVALID_REQUEST: '語音連線請求格式不正確，請重新開始語音。',
  },
  en: {
    VOICE_NOT_CONFIGURED: 'Voice is not set up on this computer yet. Ask the person who runs the workbench to set it up, then try again.',
    VOICE_NO_ACCESS: 'This account cannot use voice. Check the account permissions, then try again.',
    VOICE_LIMIT: 'The voice service has reached its usage or connection limit. Try again later.',
    VOICE_BUSY: 'Voice requests are coming in too fast. Wait a moment and try again.',
    VOICE_UNAVAILABLE: 'The voice service is not reachable right now. Try again later.',
    INVALID_REQUEST: 'The voice connection request was not valid. Start voice again.',
  },
});
