'use client';
import { Suspense, useState } from 'react';
import { Download } from 'lucide-react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { LoadingIndicator } from '@/components/loading-indicator';
import { preloadableScreen } from '@/lib/preloadable-screen';
import type { Campaign, Format } from '@/lib/document';

const loadContent = preloadableScreen(() =>
  import('./export-menu-content').then((module) => ({ default: module.ExportMenuContent })),
);
const ExportMenuContent = loadContent.Screen;

export function ExportMenu({
  campaign,
  format,
  open,
  onOpenChange,
}: {
  campaign: Campaign;
  format: Format;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [scope, setScope] = useState('current');
  const [formats, setFormats] = useState<Format[]>([
    'portrait', 'story', 'square', 'landscape', 'print',
  ]);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<string[]>([
    campaign.activeCanvasId ?? 'main',
  ]);
  const prepare = () => { void loadContent().catch(() => {}); };
  return (
    <Popover open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }}>
      <Tooltip>
        <TooltipTrigger
          onPointerEnter={prepare}
          onFocus={prepare}
          render={
            <PopoverTrigger
              render={
                <Button
                  className="studio-download-button zen-nav-icon"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Download design"
                />
              }
            />
          }
        >
          <Download size={15} />
        </TooltipTrigger>
        <TooltipContent role="tooltip">Download design</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" sideOffset={10} className="export-popover">
        <PopoverTitle>Download your design</PopoverTitle>
        <Suspense fallback={<LoadingIndicator label="Opening download options" />}>
          <ExportMenuContent
            campaign={campaign}
            format={format}
            scope={scope}
            setScope={setScope}
            formats={formats}
            setFormats={setFormats}
            busy={busy}
            setBusy={setBusy}
            checked={checked}
            setChecked={setChecked}
            onOpenChange={onOpenChange}
          />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}
