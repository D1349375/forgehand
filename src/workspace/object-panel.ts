import { WorkspaceError, findObject, replaceModel, type Workspace } from '../../shared/workspace';
import { objectNameText, type ObjectNameCode } from '../i18n/workspace';

/**
 * Pure helpers for the 物件 panel. No DOM, no state.
 */

/** Longest object name; the same limit as every model and part name. */
export const OBJECT_NAME_MAX = 500;

/**
 * A rejected object name. The code says why; `message` is the zh-TW text so existing callers keep working, and the panel
 * renders `objectNameText(code, …, lang)` in the current language (english-ui R17, R46).
 */
export class ObjectNameError extends Error {
  readonly code: ObjectNameCode;
  constructor(code: ObjectNameCode) {
    super(objectNameText(code, OBJECT_NAME_MAX, 'zh-TW'));
    this.name = 'ObjectNameError';
    this.code = code;
  }
}

export interface ObjectRow { id: string; name: string; partCount: number; active: boolean }

/** One row per object, in workspace order (the order of `workspace.objects`). */
export function objectRows(workspace: Pick<Workspace, 'objects' | 'activeObjectId'>): ObjectRow[] {
  return workspace.objects.map(object => ({
    id: object.id,
    name: object.model.name,
    partCount: object.model.parts.length,
    active: object.id === workspace.activeObjectId,
  }));
}

/**
 * Renames an object by changing `model.name` (nothing else). The text is
 * trimmed; empty or over-long names throw an `ObjectNameError` with a code.
 * An unchanged name returns the same workspace, so it is no undo step.
 */
export function renameObject(workspace: Workspace, id: string, text: string): Workspace {
  const name = text.trim();
  if (!name) throw new ObjectNameError('EMPTY');
  if (name.length > OBJECT_NAME_MAX) throw new ObjectNameError('TOO_LONG');
  const object = findObject(workspace, id);
  if (!object) throw new WorkspaceError('UNKNOWN_OBJECT');
  if (object.model.name === name) return workspace;
  return replaceModel(workspace, id, { ...object.model, name });
}
