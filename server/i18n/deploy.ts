import { defineText } from '../../shared/i18n/define';
/**
 * Sentences for the daily limit answer of the public demo (deploy R9). The sentence names no setting,
 * no counter and no provider. The route sends the sentence for the request language.
 */
export const DEPLOY_ERRORS = defineText({
  'zh-TW': {
    DAILY_LIMIT: '線上示範今天的額度已用完，明天再來試試吧！',
  },
  en: {
    DAILY_LIMIT: 'The online demo has used up the quota for today. Come back tomorrow and try again!',
  },
});
