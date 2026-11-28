import { FORMATS, type Format } from './document.ts';
import type { SocialPlatform } from './social-contract.ts';

export type DesignSize = { width: number; height: number };
export type DesignPreset = {
  id: string;
  ratio: string;
  format: Format;
  size: DesignSize;
  label: string;
  channels: Partial<Record<SocialPlatform, string>>;
  note?: string;
};

/** Practical composition presets. Custom dimensions cover intermediate ratios.
 * Native-app photo sizes are distinguished from connected publishing limits.
 * Sources and API boundaries: docs/SOCIAL-PUBLISHING.md. */
export const SOCIAL_DESIGN_PRESETS: DesignPreset[] = [
  {
    id: 'portrait',
    ratio: '4:5',
    format: 'portrait',
    size: FORMATS.portrait,
    label: 'Portrait',
    channels: {
      instagram: 'Feed post',
      facebook: 'Feed post',
      linkedin: 'Feed post',
      x: 'Photo post',
    },
  },
  {
    id: 'square',
    ratio: '1:1',
    format: 'square',
    size: FORMATS.square,
    label: 'Square',
    channels: {
      instagram: 'Feed post',
      facebook: 'Feed post',
      linkedin: 'Feed post',
      x: 'Photo post',
    },
  },
  {
    id: 'story',
    ratio: '9:16',
    format: 'story',
    size: FORMATS.story,
    label: 'Vertical',
    channels: {
      instagram: 'Stories & Reels',
      facebook: 'Stories & Reels',
      linkedin: 'Vertical video',
      x: 'Vertical video',
    },
  },
  {
    id: 'wide',
    ratio: '1.91:1',
    format: 'custom',
    size: { width: 1080, height: 566 },
    label: 'Wide',
    channels: {
      instagram: 'Feed post',
      facebook: 'Feed post',
      linkedin: 'Feed post',
      x: 'Photo post',
    },
  },
  {
    id: 'landscape',
    ratio: '16:9',
    format: 'landscape',
    size: FORMATS.landscape,
    label: 'Landscape',
    channels: {
      instagram: 'Landscape video',
      facebook: 'Landscape video',
      linkedin: 'Landscape video',
      x: 'Photo & video',
    },
  },
  {
    id: 'tall',
    ratio: '3:4',
    format: 'custom',
    size: { width: 1080, height: 1440 },
    label: 'Tall portrait',
    channels: {
      instagram: 'Native app photo',
      facebook: 'Photo post',
      x: 'Photo post',
    },
    note: 'Connected feed posts keep the whole design with padding when needed.',
  },
  {
    id: 'classic',
    ratio: '3:2',
    format: 'custom',
    size: { width: 1620, height: 1080 },
    label: 'Classic photo',
    channels: {
      facebook: 'Photo post',
      linkedin: 'Photo post',
      x: 'Photo post',
    },
  },
  {
    id: 'panoramic',
    ratio: '2:1',
    format: 'custom',
    size: { width: 1200, height: 600 },
    label: 'Panoramic',
    channels: { x: 'Photo post' },
  },
  {
    id: 'print',
    ratio: 'A4',
    format: 'print',
    size: FORMATS.print,
    label: 'Print',
    channels: {},
  },
];

export function presetMatches(size: DesignSize, preset: DesignPreset) {
  return size.width === preset.size.width && size.height === preset.size.height;
}
