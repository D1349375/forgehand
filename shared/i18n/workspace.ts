import { defineText } from './define';

/**
 * Workspace error texts and the joining messages of `shared/contact.ts` in both languages (english-ui R13, R55).
 * `WorkspaceError` keeps its code; `workspaceErrorText` renders it. `max` is the object or joint limit, which the
 * caller passes so the number is never written in the text.
 */
export const WORKSPACE_TEXT = defineText({
  'zh-TW': {
    invalidWorkspace: '工作區資料無效。',
    objectLimit: (p: { max: number }) => `工作區最多 ${p.max} 個物件，請先刪除一個物件。`,
    unknownObject: '找不到指定的物件。',
    duplicateObject: '工作區內已有相同編號的物件。',
    invalidSelection: '選取的零件無效。',
    jointLimit: (p: { max: number }) => `工作區最多 ${p.max} 個接合，請先刪除一個接合。`,
    unknownJoint: '找不到指定的接合。',
    invalidJoint: '接合資料無效。',
    cannotAlign: '兩個面的方向差太多，請先旋轉物件。',
    linked: '這兩個物件還透過其他接合相連，無法單獨對齊。',
    unknownPart: '找不到指定的零件。',
    wholeObject: '這個零件連同子零件就是整個物件，不需要拉出。',
    /** The summary of an object pulled out of another (`pullOutPart`). Chinese only until the pull-out input has a language. */
    pulledSummary: (p: { name: string }) => `從「${p.name}」拉出的零件。`,
    /** The messages of a failed join plan (`planJoin`, design 4.6). `cannotAlign` is the same text as the workspace error. */
    contact: {
      noContactFace: '這兩個零件沒有可以接合的平面。',
      notTouching: '這兩個面沒有貼合；已接合在一起的零件只能在接觸面上新增接合。',
    },
  },
  en: {
    invalidWorkspace: 'The workspace data is not valid.',
    objectLimit: p => `The workspace holds up to ${p.max} objects. Delete one object first.`,
    unknownObject: 'The object was not found.',
    duplicateObject: 'The workspace already has an object with this ID.',
    invalidSelection: 'The selected parts are not valid.',
    jointLimit: p => `The workspace holds up to ${p.max} joints. Delete one joint first.`,
    unknownJoint: 'The joint was not found.',
    invalidJoint: 'The joint data is not valid.',
    cannotAlign: 'The two faces point too far apart. Rotate the object first.',
    linked: 'These two objects are still joined by other joints, so they cannot be aligned on their own.',
    unknownPart: 'The part was not found.',
    wholeObject: 'This part and its sub-parts are the whole object, so there is nothing to pull out.',
    pulledSummary: p => `Part pulled out of “${p.name}”.`,
    contact: {
      noContactFace: 'These two parts have no flat face to join.',
      notTouching: 'These two faces do not touch. Parts that are already joined can only get new joints on their contact faces.',
    },
  },
});
