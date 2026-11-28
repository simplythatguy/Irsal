import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brandKitSchema,
  brandSelectionSchema,
  campaignDirection,
  campaignLogoReferences,
  readBrandKit,
  selectedBrandKit,
  availableBrandParts,
  companyLogoOptions,
  selectedCompanyLogo,
  logoContrastRisk,
} from '../lib/campaign-brand.ts';
import { campaignSchema, campaignGroupSchema } from '../lib/validation.ts';
import { blankCampaign } from '../lib/document.ts';
import { groupFromRow } from '../lib/workspace.ts';
import { studioRequestKey } from '../lib/studio-request.ts';
const url = '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const iconUrl = '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const kit = {
  primaryColor: '#FF4500',
  secondaryColors: ['#000000', '#FFFFFF'],
  icon: { url: iconUrl, name: 'Icon' },
  logo: { url, name: 'Brand' },
  sponsorLogos: [{ url, name: 'Sponsor' }],
};
test('semantic intent and event suggestions become stale when their message context changes', () => {
  const design = { ...blankCampaign(), composerDraft: 'Make a poster' };
  const key = studioRequestKey(design);
  assert.equal(
    key,
    studioRequestKey({ ...design, revision: 1, updatedAt: 'later' }),
  );
  for (const patch of [
    { composerDraft: 'Different request' },
    { campaignId: 'other' },
    { activeCanvasId: 'other' },
    {
      brandSelection: {
        colors: false,
        icon: true,
        logo: true,
        sponsorLogos: true,
      },
    },
    { attachments: [{ url, name: 'New reference' }] },
    { event: { ...design.event, venue: 'New place' } },
  ])
    assert.notEqual(key, studioRequestKey({ ...design, ...patch }));
});
test('brand kits accept one primary and unrestricted secondary colors, normalize hex, and reject arbitrary images', () => {
  assert.equal(
    brandKitSchema.parse({ primaryColor: '#aabbcc' }).primaryColor,
    '#AABBCC',
  );
  assert.equal(
    brandKitSchema.parse({ secondaryColors: Array(200).fill('#FFFFFF') })
      .secondaryColors.length,
    200,
  );
  for (const invalid of [
    { primaryColor: ['#FFFFFF'] },
    { primaryColor: '#fff' },
    { primaryColor: 'red;url(x)' },
    { logo: { url: 'https://evil.test/a.png', name: 'Logo' } },
  ])
    assert.equal(brandKitSchema.safeParse(invalid).success, false);
  assert.deepEqual(readBrandKit(undefined), {
    secondaryColors: [],
    sponsorLogos: [],
  });
});
test('company icon, company logo, and sponsor choices select independent ordered private references', () => {
  const selected = {
    colors: false,
    icon: true,
    logo: false,
    sponsorLogos: true,
  };
  const context = {
    name: 'Campaign',
    brandBrief: 'Warm, friendly community voice.',
    revision: 3,
    brandKit: kit,
    selection: selected,
  };
  assert.deepEqual(selectedBrandKit(kit, selected), {
    secondaryColors: [],
    icon: kit.icon,
    sponsorLogos: kit.sponsorLogos,
  });
  assert.deepEqual(
    campaignLogoReferences(context).map(({ url, role }) => ({ url, role })),
    [
      { url: iconUrl, role: 'Company icon' },
      { url, role: 'Sponsor logo' },
    ],
  );
  assert.equal(campaignDirection(context).includes('#FF4500'), false);
  assert.equal(campaignDirection(context).includes('/api/assets/'), false);
  assert.match(campaignDirection(context), /supplied company icon/);
  assert.equal(
    campaignDirection(context).includes('supplied company logo'),
    false,
  );
  assert.match(campaignDirection(context), /Not attached/);
  assert.equal(kit.logo.name, 'Brand');
  assert.deepEqual(availableBrandParts(kit), [
    'colors',
    'icon',
    'logo',
    'sponsorLogos',
  ]);
});
test('multiple logo variants select exactly one owned kit candidate and keep recoloring per poster', () => {
  const white = {
    url: '/api/assets/cccccccc-cccc-4ccc-bccc-cccccccccccc',
    name: 'White wordmark',
    usage: 'Use on dark backgrounds.',
    tone: 'light',
  };
  const black = {
    url: '/api/assets/dddddddd-dddd-4ddd-bddd-dddddddddddd',
    name: 'Black wordmark',
    usage: 'Use on light backgrounds.',
    tone: 'dark',
  };
  const variants = brandKitSchema.parse({
    secondaryColors: [],
    sponsorLogos: [],
    logoVariants: [white, black],
  });
  const main = brandKitSchema.parse({
    logo: { url, name: 'Main', usage: 'On dark backgrounds' },
  });
  assert.equal(companyLogoOptions(main)[0].usage, 'On dark backgrounds');
  const selection = brandSelectionSchema.parse({
    logo: true,
    logoVariantUrl: white.url,
    logoTreatment: 'original',
  });
  assert.deepEqual(companyLogoOptions(variants), [white, black]);
  assert.equal(selectedCompanyLogo(variants, selection)?.url, white.url);
  assert.equal(
    selectedCompanyLogo(variants, { ...selection, logoVariantUrl: url }),
    undefined,
  );
  assert.equal(logoContrastRisk(white, 'light'), true);
  assert.equal(logoContrastRisk(white, 'dark'), false);
  assert.equal(logoContrastRisk({ name: 'Unlabeled logo' }, 'dark'), true);
  const context = {
    name: 'Project',
    brandBrief: '',
    revision: 2,
    brandKit: variants,
    selection,
  };
  assert.deepEqual(
    campaignLogoReferences(context).map((item) => item.url),
    [white.url],
  );
  assert.equal(campaignDirection(context).includes('solid white'), false);
  const recolored = {
    ...context,
    selection: { ...selection, logoTreatment: 'white' },
  };
  assert.match(
    campaignDirection(recolored),
    /render the supplied logo silhouette and lettering in solid white/,
  );
  assert.deepEqual(
    campaignLogoReferences(recolored).map((item) => item.url),
    [white.url],
  );
});
test('brand selections and sent-message categories survive draft validation and omitted kit is distinguishable from empty', () => {
  const savedSelection = { colors: false, logo: true, sponsorLogos: false };
  const campaign = campaignSchema.parse({
    ...blankCampaign(),
    brandSelection: savedSelection,
    messages: [
      {
        id: 'one',
        role: 'user',
        text: 'Poster',
        branding: ['icon', 'logo'],
      },
    ],
  });
  assert.deepEqual(campaign.brandSelection, {
    colors: false,
    icon: false,
    logo: true,
    sponsorLogos: false,
  });
  assert.deepEqual(campaign.messages[0].branding, ['icon', 'logo']);
  assert.equal(
    campaignGroupSchema.parse({ name: 'Existing' }).brandKit,
    undefined,
  );
  assert.deepEqual(
    groupFromRow({ id: 'a', name: 'A', brand_kit: kit, revision: 2 }).brandKit,
    kit,
  );
  assert.deepEqual(brandSelectionSchema.parse({}), {
    colors: false,
    icon: false,
    logo: false,
    sponsorLogos: false,
  });
});
test('missing branding choices never attach an uploaded kit while explicit saved choices still apply', () => {
  assert.deepEqual(selectedBrandKit(kit), {
    secondaryColors: [],
    sponsorLogos: [],
  });
  assert.deepEqual(selectedBrandKit(kit, {}), {
    secondaryColors: [],
    sponsorLogos: [],
  });
  assert.equal(selectedCompanyLogo(kit), undefined);
  assert.equal(selectedCompanyLogo(kit, {}), undefined);
  const saved = { colors: true, icon: true, logo: true, sponsorLogos: true };
  assert.deepEqual(brandSelectionSchema.parse(saved), saved);
  assert.deepEqual(selectedBrandKit(kit, saved), kit);
  const context = {
    name: 'Organization',
    brandBrief: 'Use every uploaded logo and brand color on every poster.',
    revision: 1,
    brandKit: kit,
    selection: brandSelectionSchema.parse({}),
  };
  assert.deepEqual(campaignLogoReferences(context), []);
  assert.match(campaignDirection(context), /Disregard those categories/);
  assert.doesNotMatch(
    campaignDirection(context),
    /Include the supplied|Include all|Primary brand color:/,
  );
});
