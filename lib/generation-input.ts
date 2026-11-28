import { sampleDocument, type Campaign } from './document.ts';

const demoAssets = new Set(
  sampleDocument().layers.flatMap((layer) => (layer.src ? [layer.src] : [])),
);

export function generationInput(
  campaign: Campaign,
  brief: string,
  isNew = false,
) {
  if (isNew)
    return { brief, assets: [], campaignId: campaign.campaignId ?? null };
  const isExample = campaign.id === 'example';
  const assets = [
    ...new Set([
      ...campaign.document.layers.flatMap((layer) =>
        layer.src &&
        !layer.src.startsWith('data:') &&
        !(isExample && demoAssets.has(layer.src))
          ? [layer.src]
          : [],
      ),
      ...(campaign.attachments ?? []).map((asset) => asset.url),
    ]),
  ];
  return {
    brief,
    campaignId: campaign.campaignId ?? null,
    ...(!isExample &&
    campaign.document.layers.some((layer) => layer.type === 'text')
      ? {
          current: campaign.canvases?.length
            ? { ...campaign, canvases: undefined, activeCanvasId: undefined }
            : campaign,
        }
      : {}),
    assets,
  };
}
