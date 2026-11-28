'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Check, LayoutGrid } from 'lucide-react';
import { dimensions, type DesignCanvas, type Format } from '@/lib/document';
import { PLATFORM_NAMES, type SocialPlatform } from '@/lib/social-platforms';
import {
  SOCIAL_DESIGN_PRESETS,
  presetMatches,
  type DesignSize,
} from '@/lib/social-formats';
import { SocialPlatformIcon } from './social-platform-icon';

const tabs = [
  'all',
  'instagram',
  'whatsapp',
  'x',
  'youtube',
  'linkedin',
  'discord',
  'slack',
  'tiktok',
] as const;
const eventPresets = SOCIAL_DESIGN_PRESETS.filter(
  (preset) => preset.id !== 'tall',
).map((preset) => ({
  ...preset,
  channels: {
    ...preset.channels,
    ...(preset.id === 'story'
      ? {
          instagram: 'Story',
          tiktok: 'Photo post',
          linkedin: undefined,
          x: undefined,
        }
      : {}),
    ...(preset.id === 'portrait' || preset.id === 'square'
      ? { tiktok: 'Photo post' }
      : {}),
    ...(preset.id === 'landscape'
      ? { instagram: undefined, linkedin: 'Photo post', x: 'Photo post' }
      : {}),
    ...(['square', 'portrait', 'landscape'].includes(preset.id)
      ? {
          whatsapp: 'Message image',
          discord: 'Channel image',
          slack: 'Channel image',
        }
      : {}),
  },
}));
eventPresets.push({
  id: 'youtube-thumbnail',
  ratio: '16:9',
  format: 'custom',
  size: { width: 1280, height: 720 },
  label: 'Video thumbnail',
  channels: { youtube: 'Thumbnail' },
});
export function CanvasFormatPicker({
  canvas,
  adding,
  onSelect,
}: {
  canvas: DesignCanvas;
  adding?: boolean;
  onSelect: (format: Format, size?: DesignSize) => void;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('instagram');
  const current = dimensions(canvas.document, canvas.format);
  const presets = eventPresets.filter((p) => tab === 'all' || p.channels[tab]);
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
      <TabsList className="canvas-format-tabs" aria-label="Sizes by platform">
        {tabs.map((value) => (
          <Tooltip key={value}>
            <TooltipTrigger
              data-slot="tabs-trigger"
              render={
                <TabsTrigger
                  value={value}
                  aria-label={
                    value === 'all' ? 'All sizes' : PLATFORM_NAMES[value]
                  }
                  data-platform={value}
                />
              }
            >
              {value === 'all' ? (
                <LayoutGrid size={18} />
              ) : (
                <SocialPlatformIcon platform={value as SocialPlatform} />
              )}
            </TooltipTrigger>
            <TooltipContent role="tooltip">
              {value === 'all' ? 'All sizes' : PLATFORM_NAMES[value]}
            </TooltipContent>
          </Tooltip>
        ))}
      </TabsList>
      <TabsContent value={tab} className="canvas-format-presets">
        {presets.map((preset) => {
          const selected = !adding && presetMatches(current, preset);
          return (
            <Button
              variant="ghost"
              type="button"
              key={preset.id}
              aria-pressed={selected}
              disabled={selected && !!canvas.document.layers.length}
              title={preset.note}
              onClick={() =>
                onSelect(
                  preset.format,
                  preset.format === 'custom' ? preset.size : undefined,
                )
              }
            >
              <span className="canvas-format-shape" aria-hidden="true">
                <i
                  style={{
                    width:
                      29 * Math.min(1, preset.size.width / preset.size.height),
                    height:
                      29 * Math.min(1, preset.size.height / preset.size.width),
                  }}
                />
              </span>
              <span className="canvas-format-description">
                <strong>{preset.ratio}</strong>
                <span>
                  {tab === 'all' ? preset.label : preset.channels[tab]}
                </span>
                <small>
                  {preset.size.width} × {preset.size.height}
                </small>
              </span>
              {selected && <Check size={13} />}
            </Button>
          );
        })}
      </TabsContent>
    </Tabs>
  );
}
