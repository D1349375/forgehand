import { defineText } from './define';

/**
 * Texts of the agent's shared code (`shared/agent.ts`) in both languages (english-ui R13, R55). The validation
 * errors of an agent step are internal and English (R57), so they are not in this table.
 */
export const AGENT_TEXT = defineText({
  'zh-TW': {
    /** The label of a tool call the server does not know. */
    unknownTool: '其他步驟',
    /** The message of a request whose workspace is not valid (`AgentRequestError`). */
    invalidWorkspaceRequest: '目前工作區資料無效，無法處理這次請求。',
  },
  en: {
    unknownTool: 'Other step',
    invalidWorkspaceRequest: 'The current workspace data is not valid, so this request cannot be handled.',
  },
});
