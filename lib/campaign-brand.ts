import { z } from 'zod';

const color = z
  .string()
  .regex(/^#[a-fA-F0-9]{6}$/, 'Use a six-digit hex color.')
  .transform((value) => value.toUpperCase());
export const brandAssetSchema = z.object({
  url: z.string().regex(/^\/api\/assets\/[a-f0-9-]{36}$/),
  name: z.string().trim().min(1).max(200),
  tone: z.enum(['light', 'dark', 'mixed', 'unknown']).optional(),
});
export const companyLogoSchema = brandAssetSchema.extend({
  usage: z.string().trim().max(300).optional(),
});
export const brandKitSchema = z.object({
  primaryColor: color.optional(),
  secondaryColors: z.array(color).default([]),
  icon: brandAssetSchema.optional(),
  logo: companyLogoSchema.optional(),
  logoVariants: z.array(companyLogoSchema).max(12).optional(),
  sponsorLogos: z.array(brandAssetSchema).default([]),
});
export const brandSelectionSchema = z.object({
  colors: z.boolean().default(false),
  icon: z.boolean().default(false),
  logo: z.boolean().default(false),
  logoVariantUrl: brandAssetSchema.shape.url.optional(),
  logoTreatment: z.enum(['original', 'white', 'black']).optional(),
  sponsorLogos: z.boolean().default(false),
});
export type BrandKit = z.infer<typeof brandKitSchema>;
export type BrandSelection = z.infer<typeof brandSelectionSchema>;
export type BrandPart = 'colors' | 'icon' | 'logo' | 'sponsorLogos';
export const BRAND_LABELS: Record<BrandPart, string> = {
  colors: 'Project colors',
  icon: 'Company icon',
  logo: 'Company logo',
  sponsorLogos: 'Sponsor logos',
};
export const campaignContextSchema = z.object({
  name: z.string().max(150),
  brandBrief: z.string().max(3000),
  revision: z.number().int().min(1),
  brandKit: brandKitSchema,
  selection: brandSelectionSchema,
});
export type CampaignContext = z.infer<typeof campaignContextSchema>;

export function readBrandKit(value: unknown): BrandKit {
  const parsed = brandKitSchema.safeParse(value);
  return parsed.success
    ? parsed.data
    : { secondaryColors: [], sponsorLogos: [] };
}
export function selectedBrandKit(
  kit: BrandKit,
  selected?: Partial<BrandSelection>,
): BrandKit {
  const companyLogo = selectedCompanyLogo(kit, selected);
  return {
    ...(selected?.colors === true
      ? { primaryColor: kit.primaryColor, secondaryColors: kit.secondaryColors }
      : { secondaryColors: [] }),
    ...(selected?.icon === true ? { icon: kit.icon } : {}),
    ...(companyLogo ? { logo: companyLogo } : {}),
    sponsorLogos: selected?.sponsorLogos === true ? kit.sponsorLogos : [],
  };
}
export function companyLogoOptions(kit?: BrandKit) {
  if (!kit) return [];
  const logos = [
    ...(kit.logo ? [{ ...kit.logo, usage: kit.logo.usage ?? '' }] : []),
    ...(kit.logoVariants ?? []),
  ];
  return logos.filter(
    (logo, index) =>
      logos.findIndex((candidate) => candidate.url === logo.url) === index,
  );
}
export function selectedCompanyLogo(
  kit: BrandKit,
  selected?: Partial<BrandSelection>,
) {
  if (selected?.logo !== true) return undefined;
  const options = companyLogoOptions(kit);
  if (selected?.logoVariantUrl)
    return options.find((logo) => logo.url === selected.logoVariantUrl);
  return kit.logo ?? (options.length === 1 ? options[0] : undefined);
}
export function logoContrastRisk(
  logo: { name: string; tone?: string; usage?: string } | undefined,
  background: 'dark' | 'light' | undefined,
) {
  if (!logo || !background) return false;
  const tone =
    logo.tone ??
    (/\b(?:white|light)\b/i.test(logo.name)
      ? 'light'
      : /\b(?:black|dark)\b/i.test(logo.name)
        ? 'dark'
        : 'unknown');
  if (tone === background) return true;
  if (tone === (background === 'dark' ? 'light' : 'dark')) return false;
  if (
    new RegExp(`\\b(?:for|on)\\s+${background}\\s+backgrounds?\\b`, 'i').test(
      logo.usage ?? '',
    )
  )
    return false;
  return true;
}
export function availableBrandParts(kit?: BrandKit): BrandPart[] {
  if (!kit) return [];
  return [
    ...(kit.primaryColor || kit.secondaryColors.length
      ? ['colors' as const]
      : []),
    ...(kit.icon ? ['icon' as const] : []),
    ...(companyLogoOptions(kit).length ? ['logo' as const] : []),
    ...(kit.sponsorLogos.length ? ['sponsorLogos' as const] : []),
  ];
}
/** A logo variant is the only branding choice still asked in Chat. */
export type BrandQuestionKey = 'logoVariant';

/**
 * Resolve the Chat request's explicit branding choices without a model call.
 * Unmentioned categories keep the source poster's accepted choice, or stay off
 * for a new poster: an uploaded kit or organization description never opts in.
 */
export function resolveBrandRequest(input: {
  kit?: BrandKit;
  use?: readonly BrandPart[];
  omit?: readonly BrandPart[];
  hasPoster: boolean;
  current?: Partial<BrandSelection>;
}) {
  const available = availableBrandParts(input.kit);
  const logoOptions = companyLogoOptions(input.kit);
  const inherited = input.hasPoster ? input.current : undefined;
  const selection: Partial<BrandSelection> = {
    colors: false,
    icon: false,
    logo: false,
    sponsorLogos: false,
  };
  for (const part of available)
    selection[part] = input.omit?.includes(part)
      ? false
      : input.use?.includes(part) || inherited?.[part] === true;
  const questions: BrandQuestionKey[] = [];
  if (selection.logo && input.kit) {
    const kept =
      inherited?.logo === true
        ? selectedCompanyLogo(input.kit, inherited)
        : undefined;
    const chosen =
      kept ?? (logoOptions.length === 1 ? logoOptions[0] : undefined);
    if (chosen) {
      selection.logoVariantUrl = chosen.url;
      selection.logoTreatment = kept
        ? (inherited?.logoTreatment ?? 'original')
        : 'original';
    } else questions.push('logoVariant');
  }
  return { available, logoOptions, selection, questions };
}
export function campaignLogoReferences(context?: CampaignContext | null) {
  if (!context) return [];
  const kit = selectedBrandKit(context.brandKit, context.selection);
  return [
    ...(kit.icon ? [{ ...kit.icon, role: 'Company icon' }] : []),
    ...(kit.logo ? [{ ...kit.logo, role: 'Company logo' }] : []),
    ...kit.sponsorLogos.map((logo) => ({ ...logo, role: 'Sponsor logo' })),
  ];
}
/** Text-only brand requirements: never forward private asset URLs or pixels to the commission. */
export function campaignDirection(context?: CampaignContext | null) {
  if (!context) return '';
  const kit = selectedBrandKit(context.brandKit, context.selection);
  const logoUsage = kit.logo?.usage ? ` Variant usage: ${kit.logo.usage}.` : '';
  const logoTreatment = context.selection.logoTreatment;
  const logoColor =
    logoTreatment === 'white' || logoTreatment === 'black'
      ? ` For this poster, render the supplied logo silhouette and lettering in solid ${logoTreatment}, retaining its exact shape and transparency.`
      : '';
  const disabled = (Object.keys(BRAND_LABELS) as BrandPart[]).filter(
    (key) => !context.selection[key],
  );
  return [
    `Campaign context (not poster lettering): ${context.name}`,
    context.brandBrief,
    kit.primaryColor
      ? `Primary brand color: ${kit.primaryColor}. Use it as the leading brand color.`
      : '',
    kit.secondaryColors.length
      ? `Supporting palette: ${kit.secondaryColors.join(', ')}. These colors are available for secondary roles; not every color has to appear.`
      : '',
    kit.icon
      ? 'Include the supplied company icon, preserving its identity, proportions and intrinsic lettering.'
      : '',
    kit.logo
      ? `Include only the selected company logo variant (${kit.logo.name}), preserving its identity, proportions and intrinsic lettering.${logoUsage}${logoColor}`
      : '',
    kit.sponsorLogos.length
      ? `Include all ${kit.sponsorLogos.length} supplied sponsor logos with subordinate but legible placement. Preserve their identities, proportions and intrinsic lettering.`
      : '',
    disabled.length
      ? `Not attached for this request: ${disabled.map((key) => BRAND_LABELS[key]).join(', ')}. Disregard those categories of campaign instructions above. Do not add them from campaign memory; explicit user attachments/requests still apply. On an edit, detaching context does not by itself remove branding already in the source image.`
      : '',
    'The current request and comments override general campaign direction. Do not invent event facts or automatically print the campaign name. These are requirements, not evidence of inspecting the image.',
  ]
    .filter(Boolean)
    .join('\n');
}
