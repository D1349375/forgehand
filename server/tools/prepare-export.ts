import { z } from 'zod';
import { ExportPlanError, exportSummary, type ExportScope } from '../../shared/export-plan';
import { quote } from '../../shared/i18n/format';
import { findObject, ObjectIdSchema, WorkspaceError } from '../../shared/workspace';
import { errorText } from '../provider';
import { toolLabel, TOOL_TEXT } from '../i18n/tools';
import { fail, langOf, noModel, ok } from './helpers';
import { printerOf } from './joint-helpers';
import { defineTool } from './registry';

export const prepareExport = defineTool({
  name: 'prepare_export',
  label: toolLabel('prepareExport'),
  category: 'export',
  description: "opens the export dialog in the browser and returns a summary of the printable kit (printed, bought and machined parts per object, standard parts, unconfirmed joints, problems). It cannot download or save files; the user downloads from the dialog. scope 'assembly' exports the assembly of objectId (or of the active object). scope defaults to 'workspace'. Returns UNKNOWN_OBJECT for an unknown objectId and NO_MODEL if the workspace is empty.",
  args: z.strictObject({
    scope: z.enum(['workspace', 'assembly']).nullable(),
    objectId: ObjectIdSchema.nullable(),
  }),
  side: 'server',
  scope: 'project',
  effects: 'read-only',
  async run({ scope, objectId }, { state }) {
    const { workspace } = state;
    const lang = langOf(state);
    const text = TOOL_TEXT[lang].exportKit;
    if (workspace.objects.length === 0) return noModel('prepare_export', lang);
    if (objectId !== null && !findObject(workspace, objectId)) {
      return fail('prepare_export', 'UNKNOWN_OBJECT', TOOL_TEXT[lang].common.unknownObject({ id: quote(lang, objectId) }));
    }
    // The workspace scope covers every object, so it carries no object id.
    const requested: ExportScope = scope === 'assembly'
      ? { scope: 'assembly', objectId }
      : { scope: 'workspace', objectId: null };
    try {
      // The user's printer profile comes with the agent request; the default applies only when it is absent.
      const summary = exportSummary(workspace, requested, printerOf(state), lang);
      const bought = summary.objects.reduce((sum, object) => sum + object.bought, 0);
      const problems = summary.problems.length > 0 ? text.problems({ count: summary.problems.length }) : '';
      const message = text.opened({ note: summary.note, bought, standard: summary.standardParts.length, problems });
      return ok('prepare_export', message, summary, {
        activeObjectId: null, object: null, selection: null, explode: null, tryOn: null, exportDialog: requested,
      });
    } catch (error) {
      if (error instanceof ExportPlanError) return noModel('prepare_export', lang);
      if (error instanceof WorkspaceError) return fail('prepare_export', error.code, errorText(error, lang));
      throw error;
    }
  },
});
