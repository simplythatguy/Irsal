import type {
  Campaign,
  EventDetails,
  Format,
  PosterDocument,
} from './document.ts';
import {
  captionSource,
  eventFingerprint,
  reconcileEventContent,
} from './event-content.ts';
import { designTranscript, resolvedDesignTitle } from './workspace.ts';
import {
  canvasUnchanged,
  canvasId,
  appendCanvasResult,
} from './canvas-workspace.ts';
import { canvasesFor, posterName, selectCanvas, syncCanvases } from './canvases.ts';

export type DesignRecovery = {
  kind: 'concept' | 'completion';
  brief: string;
  feedback: string;
  reviewed: Format[];
  reflow: boolean;
  eventBasis?: string;
};

type PartialDesign = {
  event: EventDetails;
  document: PosterDocument;
  reflow: boolean;
  reviewed?: Format[];
  selectionIssues?: string[];
  selection?: string;
  timings?: Record<string, number>;
};

/** Reopening a saved design changes object identity, not its contents. */
export function canApplyDesignResult(source: Campaign, current: Campaign) {
  const id = canvasId(source);
  const original =
    source.imageComments?.filter((comment) => comment.canvasId === id) ?? [];
  const pending =
    current.imageComments?.filter((comment) => comment.canvasId === id) ?? [];
  return (
    canvasUnchanged(source, current) &&
    JSON.stringify(original) === JSON.stringify(pending)
  );
}

/** Event facts edited after submission take precedence over the saved result. */
export function generatedEventFacts(
  source: Campaign,
  current: Campaign,
  generated: EventDetails,
): EventDetails {
  const event = { ...generated };
  for (const field of [
    'title',
    'organizer',
    'date',
    'time',
    'venue',
    'description',
    'website',
  ] as const)
    if (current.event[field] !== source.event[field])
      event[field] = current.event[field];
  return event;
}

/** Each image-chat edit is an independent poster; its source is never replaced. */
export function appendDesignResult(
  current: Campaign,
  source: Campaign,
  update: (value: Campaign) => Campaign,
  id: string,
) {
  if (current.id !== source.id)
    throw Error('The result belongs to a different design.');
  const activeId = canvasId(current);
  const focusResult =
    activeId === canvasId(source) &&
    canApplyDesignResult(
      { ...source, event: current.event, eventUpdates: current.eventUpdates },
      current,
    ) &&
    !current.composerDraft?.trim();
  const appended = appendCanvasResult(
    current,
    source,
    source.document,
    posterName(canvasesFor(current).length + 1),
    id,
  );
  const target = selectCanvas(appended, id);
  const updated = update(target);
  const next = syncCanvases(
    reconcileEventContent(target, {
      ...updated,
      event: generatedEventFacts(source, current, updated.event),
    }),
  );
  return selectCanvas(next, focusResult ? id : activeId);
}

export function canRecoverInPlace(source: Campaign, current: Campaign) {
  return (
    canApplyDesignResult(source, current) &&
    (!source.document.layers.some((layer) => layer.type === 'text') ||
      !!source.generation?.recovery)
  );
}

/** A reload can leave a saved request without either a result or an error. */
export function interruptedDesignBrief(campaign: Campaign) {
  if (
    campaign.document.layers.length ||
    campaign.canvases?.some((canvas) => canvas.document.layers.length)
  )
    return '';
  const last = campaign.messages?.at(-1);
  return last?.role === 'user' ? last.text : '';
}

/** An unfinished generation is useful work, but never an approved replacement. */
export function recoverDesignDraft(
  current: Campaign,
  draft: PartialDesign,
  recovery: DesignRecovery,
): Campaign {
  const message =
    recovery.kind === 'concept'
      ? 'This direction needs more work. You can edit the draft or try another direction below.'
      : recovery.reviewed.includes('portrait')
        ? 'Your poster is ready. Some other sizes still need finishing; you can keep editing or resume below.'
        : 'Your editable draft is here. A few finishing details still need attention; resume below or make a change.';
  return reconcileEventContent(current, {
    ...current,
    event: draft.event,
    document: structuredClone(draft.document),
    name: resolvedDesignTitle(current.name, current.name, draft.event.title),
    composerDraft: current.composerDraft ?? '',
    settled: false,
    messages: designTranscript(current.messages, {
      id: crypto.randomUUID(),
      role: 'assistant',
      text: message,
    }),
    generation: {
      pipeline: 'visual-direction-v3',
      timings: draft.timings ?? {},
      selection: draft.selection,
      recovery,
    },
  });
}

export function recoveryBrief(campaign: Campaign) {
  const recovery = campaign.generation?.recovery;
  if (!recovery || recovery.eventBasis === eventFingerprint(campaign))
    return (
      recovery?.brief ?? (interruptedDesignBrief(campaign) || campaign.brief)
    );
  const current =
    'Create a new poster using this current event information. These facts and amendments replace earlier details.\n' +
    JSON.stringify(captionSource(campaign));
  if (current.length > 10000)
    throw new Error(
      'The updated event details are too long for a new direction. Shorten the event description before retrying.',
    );
  return current;
}

export function draftRecoveryUpdate(
  draft: PartialDesign,
  recovery: DesignRecovery,
) {
  return (value: Campaign) => {
    const recovered = recoverDesignDraft(value, draft, recovery);
    recovered.generation!.recovery!.eventBasis = eventFingerprint(recovered);
    return recovered;
  };
}
