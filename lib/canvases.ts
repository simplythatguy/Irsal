import {
  blankCampaign,
  layersForFormat,
  type Campaign,
  type DesignCanvas,
  type Format,
  type PosterDocument,
} from './document.ts';

/** "Poster", then "Poster 2", "Poster 3": what the host calls the event's artwork. */
export function posterName(position: number) {
  return position <= 1 ? 'Poster' : 'Poster ' + position;
}

export function canvasesFor(campaign: Campaign): DesignCanvas[] {
  if (!campaign.canvases?.length)
    return [
      {
        id: 'main',
        name: posterName(1),
        format: campaign.canvasFormat ?? 'portrait',
        document: campaign.document,
        generation: campaign.generation,
      },
    ];
  const activeId = campaign.activeCanvasId ?? campaign.canvases[0].id;
  return campaign.canvases.map((saved) => {
    const canvas = {
      ...saved,
      // Older default names ("Design 2", "Canvas 2", "Version 2") read as the poster they are.
      name: saved.name.replace(/^(?:Canvas|Version|Design) (\d+)$/, (_, position: string) => posterName(Number(position))),
    };
    return canvas.id === activeId
      ? {
          ...canvas,
          document: campaign.document,
          format: campaign.canvasFormat ?? canvas.format,
          generation: campaign.generation,
        }
      : canvas;
  });
}

function newest(canvases: DesignCanvas[]) {
  return canvases.reduce<DesignCanvas | undefined>(
    (latest, canvas) =>
      !latest ||
      (canvas.generation?.completedAt ?? '') >=
        (latest.generation?.completedAt ?? '')
        ? canvas
        : latest,
    undefined,
  );
}

/** Every poster made to be chosen between, in any set the organizer was shown. */
function choiceCandidates(campaign: Campaign) {
  return new Set([
    ...(campaign.posterChoice?.canvasIds ?? []),
    ...(campaign.messages ?? []).flatMap((message) =>
      message.posterChoice ? (message.canvasIds ?? []) : [],
    ),
  ]);
}

/**
 * The event's poster on Overview, Create, Share and the event list: the one the organizer chose with
 * Use this, until a newer poster is made; otherwise the newest completed poster, independent of which
 * older poster is selected. Candidates the organizer has not chosen never take its place.
 */
export function eventPosterCanvas(
  campaign: Campaign,
): DesignCanvas | undefined {
  const posters = canvasesFor(campaign).filter(
    (canvas) => canvas.document.layers.length,
  );
  const chosen = posters.find(
    (canvas) => canvas.id === campaign.poster?.canvasId,
  );
  const candidates = choiceCandidates(campaign);
  const latest = newest(posters.filter((canvas) => !candidates.has(canvas.id)));
  if (
    chosen &&
    (!latest || (latest.generation?.completedAt ?? '') <= campaign.poster!.chosenAt)
  )
    return chosen;
  return latest ?? chosen ?? newest(posters);
}

/** A poster's complete image, or null before it has one. */
export function posterThumbnail(canvas: DesignCanvas | undefined): string | null {
  if (!canvas) return null;
  const document = canvas.document;
  const layers = document.overrides[canvas.format] ?? document.layers;
  return (
    layers.find((layer) => layer.type === 'image' && layer.src?.trim())?.src ||
    document.artDirection?.artworkUrl ||
    null
  );
}

export function eventPosterThumbnail(campaign: Campaign): string | null {
  return posterThumbnail(eventPosterCanvas(campaign));
}

/**
 * The posters still waiting for the organizer's choice, in their reserved order. A candidate without a
 * canvas is still being made. The set ends when one is chosen, when a newer poster is made outside it,
 * or when none of its posters remain.
 */
export function pendingPosterChoice(campaign: Campaign) {
  const choice = campaign.posterChoice;
  if (!choice || choice.canvasIds.includes(campaign.poster?.canvasId ?? ''))
    return null;
  const canvases = canvasesFor(campaign);
  const candidates = choice.canvasIds.map((id) => ({
    id,
    canvas: canvases.find(
      (canvas) => canvas.id === id && canvas.document.layers.length,
    ),
  }));
  const outside = canvases.some(
    (canvas) =>
      canvas.document.layers.length &&
      !choice.canvasIds.includes(canvas.id) &&
      (canvas.generation?.completedAt ?? '') > choice.createdAt,
  );
  return outside ? null : { id: choice.id, candidates };
}

/** Use this: the chosen poster becomes the event poster and the selected poster in Canvas. */
export function choosePoster(
  campaign: Campaign,
  id: string,
  now = new Date(),
): Campaign {
  if (!canvasesFor(campaign).some((canvas) => canvas.id === id && canvas.document.layers.length))
    return campaign;
  return {
    ...selectCanvas(campaign, id),
    poster: { canvasId: id, chosenAt: now.toISOString() },
  };
}

/** The choice row lists each reserved poster once it exists, so saved references stay valid. */
export function syncPosterChoice(campaign: Campaign): Campaign {
  const choice = campaign.posterChoice;
  if (!choice) return campaign;
  const existing = new Set(canvasesFor(campaign).map((canvas) => canvas.id));
  return {
    ...campaign,
    messages: campaign.messages?.map((message) =>
      message.id === choice.id
        ? {
            ...message,
            canvasIds: choice.canvasIds.filter((id) => existing.has(id)),
          }
        : message,
    ),
  };
}

/** A candidate that failed or was removed leaves the set; an empty set ends. */
export function withoutPosterChoice(campaign: Campaign, id: string): Campaign {
  const choice = campaign.posterChoice;
  if (!choice?.canvasIds.includes(id)) return campaign;
  const canvasIds = choice.canvasIds.filter((value) => value !== id);
  return syncPosterChoice({
    ...campaign,
    posterChoice: canvasIds.length ? { ...choice, canvasIds } : undefined,
  });
}

export function renameCanvas(
  campaign: Campaign,
  id: string,
  name: string,
): Campaign {
  const title = name.trim();
  if (!title || title.length > 100)
    throw Error('Use a design name between 1 and 100 characters.');
  const canvases = canvasesFor(campaign);
  if (!canvases.some((canvas) => canvas.id === id)) return campaign;
  return {
    ...campaign,
    canvases: canvases.map((canvas) =>
      canvas.id === id ? { ...canvas, name: title } : canvas,
    ),
  };
}
export function reorderLayer(
  document: PosterDocument,
  format: Format,
  id: string,
  index: number,
): PosterDocument {
  const layers = [...layersForFormat(document, format)];
  const from = layers.findIndex((layer) => layer.id === id);
  const to = Math.max(0, Math.min(layers.length - 1, index));
  if (from < 0 || from === to) return document;
  const [layer] = layers.splice(from, 1);
  layers.splice(to, 0, layer);
  return {
    ...document,
    overrides: { ...document.overrides, [format]: layers },
  };
}

export function syncCanvases(campaign: Campaign): Campaign {
  if (!campaign.canvases?.length) return campaign;
  const activeId = campaign.canvases.some(
    (canvas) => canvas.id === campaign.activeCanvasId,
  )
    ? campaign.activeCanvasId!
    : campaign.canvases[0].id;
  return {
    ...campaign,
    activeCanvasId: activeId,
    canvases: canvasesFor({ ...campaign, activeCanvasId: activeId }),
  };
}

export function selectCanvas(campaign: Campaign, id: string): Campaign {
  const canvases = canvasesFor(campaign);
  const canvas = canvases.find((item) => item.id === id);
  if (!canvas || id === (campaign.activeCanvasId ?? 'main')) return campaign;
  return {
    ...campaign,
    canvases,
    activeCanvasId: id,
    canvasFormat: canvas.format,
    document: canvas.document,
    generation: canvas.generation,
  };
}

export function addCanvas(
  campaign: Campaign,
  afterId: string,
  format: Format,
  duplicate = false,
  id = crypto.randomUUID(),
  atEnd = false,
): Campaign {
  const canvases = canvasesFor(campaign);
  if (canvases.length >= 12)
    throw Error('You can keep up to 12 designs in this workspace.');
  const index = canvases.findIndex((item) => item.id === afterId);
  const source = canvases[index < 0 ? canvases.length - 1 : index];
  const canvas: DesignCanvas = {
    id,
    name: duplicate
      ? (source.name + ' copy').slice(0, 100)
      : posterName(canvases.length + 1),
    format,
    document: duplicate
      ? structuredClone(source.document)
      : blankCampaign().document,
    generation: duplicate ? structuredClone(source.generation) : undefined,
  };
  canvases.splice(atEnd || index < 0 ? canvases.length : index + 1, 0, canvas);
  return {
    ...campaign,
    canvases,
    activeCanvasId: id,
    canvasFormat: format,
    document: canvas.document,
    generation: canvas.generation,
  };
}

export function removeCanvas(campaign: Campaign, id: string): Campaign {
  const canvases = canvasesFor(campaign);
  if (canvases.length < 2)
    throw Error('Keep at least one design in this workspace.');
  const index = canvases.findIndex((item) => item.id === id);
  if (index < 0) return campaign;
  canvases.splice(index, 1);
  // Conversation images and manual carousel groups must never keep dangling IDs.
  const references = {
    messages: campaign.messages?.map((message) =>
      message.canvasIds?.includes(id)
        ? {
            ...message,
            canvasIds: message.canvasIds.filter((canvasId) => canvasId !== id),
          }
        : message,
    ),
    carouselGroups: campaign.carouselGroups
      ?.map((group) => ({
        ...group,
        canvasIds: group.canvasIds.filter((canvasId) => canvasId !== id),
      }))
      .filter((group) => group.canvasIds.length >= 2),
  };
  if (id !== (campaign.activeCanvasId ?? 'main'))
    return { ...campaign, ...references, canvases };
  const next = canvases[Math.min(index, canvases.length - 1)];
  return {
    ...campaign,
    ...references,
    canvases,
    activeCanvasId: next.id,
    canvasFormat: next.format,
    document: next.document,
    generation: next.generation,
  };
}
