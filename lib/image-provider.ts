export type ArtworkPurpose =
  | 'concept'
  | 'asset'
  | 'cleanup'
  | 'routine-edit'
  | 'edit';

export const RUNWARE_SUNBURST_MODEL = 'openai:gpt-image@2.5-sunburst';

/** Only a plain backdrop recolor has qualified for the routine edit route. */
export function artworkEditPurpose(kind?: 'background-color' | 'complex') {
  return kind === 'background-color' ? 'routine-edit' : 'edit';
}
export type ImageProviderEnv = {
  IMAGE_PROVIDER?: string;
  RUNWARE_API_KEY?: string;
  RUNWARE_IMAGE_MODEL?: string;
  RUNWARE_IMAGE_EDIT_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_IMAGE_MODEL?: string;
  OPENAI_IMAGE_EDIT_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_IMAGE_MODEL?: string;
};

export function imageProvider(
  env: ImageProviderEnv,
  purpose: ArtworkPurpose = 'asset',
) {
  const provider = env.IMAGE_PROVIDER?.trim();
  if (provider && !['runware', 'auto'].includes(provider))
    throw new Error(
      'Irsal image generation and editing require Runware Sunburst.',
    );
  const modifying = ['cleanup', 'routine-edit', 'edit'].includes(purpose);
  const configured = (
    modifying ? env.RUNWARE_IMAGE_EDIT_MODEL : env.RUNWARE_IMAGE_MODEL
  )?.trim();
  if (configured && configured !== RUNWARE_SUNBURST_MODEL)
    throw new Error(
      `${modifying ? 'RUNWARE_IMAGE_EDIT_MODEL' : 'RUNWARE_IMAGE_MODEL'} must select Runware Sunburst.`,
    );
  return { provider: 'runware' as const, model: RUNWARE_SUNBURST_MODEL };
}

export function imageProviderReady(env: ImageProviderEnv) {
  imageProvider(env);
  return !!env.RUNWARE_API_KEY?.trim();
}

/** Near-exact ratios at comparable pixel counts, within GPT Image's current limits. */
export function openAIArtworkSize(ratio: string, size: '1K' | '2K' | '4K') {
  const sizes: Record<string, [string, string, string]> = {
    '1:1': ['1024x1024', '2048x2048', '2880x2880'],
    '3:2': ['1248x832', '2496x1664', '3520x2352'],
    '2:3': ['832x1248', '1664x2496', '2352x3520'],
    '4:5': ['928x1152', '1856x2304', '2560x3200'],
    '16:9': ['1360x768', '2720x1536', '3840x2160'],
  };
  const entry = sizes[ratio];
  if (!entry) throw new Error('Unsupported artwork aspect ratio.');
  return entry[size === '1K' ? 0 : size === '2K' ? 1 : 2];
}
