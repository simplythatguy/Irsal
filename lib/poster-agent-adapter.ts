import { canvasesFor, removeCanvas, selectCanvas } from './canvases.ts';
import { applyStudioEventCommand } from './studio-native-actions.ts';
import { studioToolSchemas, type StudioCommand } from './studio-tools.ts';
import {
  nativeFailure,
  nativeResult,
  nativeScope,
  reviewNative,
  sameNativeValue,
  saveNativeEvent,
  type NativeOptions,
  type StudioWorkspaceContext,
} from './studio-workspace-native.ts';

/** Native image/history operations only. Export modules stay off the main bundle. */
export async function executePosterCommand(
  command: StudioCommand,
  options: NativeOptions,
  context: StudioWorkspaceContext,
) {
  try {
    if (command.tool !== 'manage_posters' && command.tool !== 'update_event')
      return nativeResult(
        'unavailable',
        'This adapter handles posters and event facts only.',
      );
    return await reviewNative(command, options, context, async () => {
      const current = structuredClone(nativeScope(command, options, context));
      if (command.tool === 'update_event') {
        studioToolSchemas.update_event.parse(command.args);
        if (!Object.keys(command.args).length)
          throw Error('No event changes were supplied.');
        const next = applyStudioEventCommand(current, command);
        return {
          summary: `Update event ${JSON.stringify(current.name)} (${current.id}), revision ${current.revision}, with these exact fields:\n${JSON.stringify(command.args)}`,
          apply: async () => {
            await saveNativeEvent(context, current, () => next);
            return nativeResult('completed', 'Event details saved.');
          },
        };
      }
      const args = studioToolSchemas.manage_posters.parse(command.args);
      const { action, canvasIds } = args;
      const posters = canvasesFor(current);
      const selected = canvasIds.map((id) =>
        posters.find((poster) => poster.id === id),
      );
      if (selected.some((poster) => !poster))
        throw Error('Choose exact poster IDs from this event.');
      if (
        ['select', 'delete', 'download', 'rename'].includes(action) &&
        canvasIds.length !== 1
      )
        throw Error('Choose exactly one existing poster.');
      if (['undo', 'redo'].includes(action) && canvasIds.length)
        throw Error(
          'Undo and redo apply to the event history; omit poster IDs.',
        );
      if (!['group', 'ungroup'].includes(action) && args.groupId)
        throw Error('This operation cannot change a carousel group.');
      if (!['group', 'rename'].includes(action) && args.name)
        throw Error('This operation cannot rename a poster or group.');
      if (action !== 'download' && args.downloadFormat)
        throw Error('Only download accepts a file format.');
      if (context.busy && ['delete', 'undo', 'redo'].includes(action))
        throw Error(
          'Wait for the current poster request before changing poster history.',
        );
      const poster = selected[0];
      const identity = `Event ${JSON.stringify(current.name)}${poster ? `; poster ${JSON.stringify(poster.name)}` : ''}.`;
      if (action === 'download') {
        if (!poster?.document.layers.length)
          throw Error('Finish the poster before downloading it.');
        const format = args.downloadFormat;
        if (!format) throw Error('Choose png, svg or youtube_jpeg.');
        return {
          summary: `Download ${format === 'youtube_jpeg' ? 'a contained 1280 × 720 YouTube thumbnail JPEG' : format.toUpperCase()}. ${identity} This starts a local browser download; it does not publish or upload.`,
          apply: async () => {
            const { download, fileName, exportPng, exportSvg } =
              await import('./export.ts');
            const blob =
              format === 'png'
                ? await exportPng(poster.document, poster.format)
                : format === 'svg'
                  ? new Blob(
                      [await exportSvg(poster.document, poster.format)],
                      { type: 'image/svg+xml' },
                    )
                  : await (
                      await import('./social-client.ts')
                    ).socialPosterBlob(poster, { width: 1280, height: 720 });
            nativeScope(command, options, context);
            sameNativeValue(current, context.getCampaign());
            download(
              blob,
              fileName(poster.name || current.name) +
                (format === 'youtube_jpeg' ? '.jpg' : '.' + format),
            );
            return nativeResult(
              'completed',
              'Browser download started. File saving by the browser is not verified.',
              { canvasId: poster.id, format },
            );
          },
        };
      }
      if (action === 'undo' || action === 'redo') {
        const available = action === 'undo' ? context.canUndo : context.canRedo;
        const perform = action === 'undo' ? context.undo : context.redo;
        if (!available || !perform)
          throw Error(`There is nothing available to ${action}.`);
        return {
          summary: `${action === 'undo' ? 'Undo the most recent native event edit' : 'Redo the next native event edit'}. ${identity} Poster content, groups and event fields may change. This does not cancel generation or reverse any external publication. The conversation stays intact.`,
          apply: async () => {
            sameNativeValue(current, context.getCampaign());
            perform();
            const restored = context.getCampaign();
            const ids = new Set(
              canvasesFor(restored).map((poster) => poster.id),
            );
            // The native history restores content. Keep this conversation and its
            // authorizing message, pruning references to posters that were undone.
            context.change(
              (value) => ({
                ...value,
                messages: current.messages?.map((message) => ({
                  ...message,
                  ...(message.canvasIds
                    ? {
                        canvasIds: message.canvasIds.filter((id) =>
                          ids.has(id),
                        ),
                      }
                    : {}),
                })),
              }),
              false,
            );
            const saved = await context.save();
            if (saved.id !== current.id || saved.revision <= current.revision)
              throw Error(
                'History change was not confirmed by the native save.',
              );
            context.cache.invalidate('/api/workspace');
            context.refreshWorkspace();
            return nativeResult(
              'completed',
              action === 'undo'
                ? 'Native event edit undone and saved.'
                : 'Native event edit redone and saved.',
            );
          },
        };
      }
      const next =
        action === 'delete'
          ? removeCanvas(current, canvasIds[0])
          : action === 'select'
            ? selectCanvas(current, canvasIds[0])
            : applyStudioEventCommand(current, command);
      const summary =
        action === 'delete'
          ? `Delete this poster from the event and its current carousel references. Saved history remains available to Undo. No published post is deleted. ${identity}`
          : action === 'select'
            ? `Select this poster without changing screens. ${identity}`
            : `Save poster organization: ${JSON.stringify(args)}. ${identity}`;
      return {
        summary,
        apply: async () => {
          await saveNativeEvent(context, current, () => next);
          return {
            ...nativeResult(
              'completed',
              action === 'delete'
                ? 'Poster deleted from the current event.'
                : action === 'select'
                  ? 'Poster selected. Your screen is unchanged.'
                  : 'Poster organization saved.',
            ),
            ...(action === 'delete' ? {} : { canvasIds }),
          };
        },
      };
    });
  } catch (cause) {
    return nativeFailure(cause, options);
  }
}
