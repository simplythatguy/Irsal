'use client';
import type { Dispatch, SetStateAction } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Choice } from './select-choice';
import { Poster } from './poster';
import { FORMATS, dimensions, type Campaign, type Format } from '@/lib/document';
import { canvasesFor } from '@/lib/canvases';
import { toast } from '@/lib/notifications';

export function ExportMenuContent({
  campaign, format, scope, setScope, formats, setFormats, busy, setBusy,
  checked, setChecked, onOpenChange,
}: {
  campaign: Campaign;
  format: Format;
  scope: string;
  setScope: Dispatch<SetStateAction<string>>;
  formats: Format[];
  setFormats: Dispatch<SetStateAction<Format[]>>;
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  checked: string[];
  setChecked: Dispatch<SetStateAction<string[]>>;
  onOpenChange: (open: boolean) => void;
}) {
  const canvases = canvasesFor(campaign);
  const readyFormats = campaign.document.preparedFormats;
  const exportableCanvases = canvases.filter(
    (canvas) => canvas.document.layers.length > 0,
  );
  const selectedFormats = formats.filter(
    (value) => !readyFormats || readyFormats.includes(value),
  );
  const selectedIds = checked.filter((id) =>
    canvases.some(
      (canvas) => canvas.id === id && canvas.document.layers.length > 0,
    ),
  );
  const size = dimensions(campaign.document, format);
  async function download() {
    setBusy(true);
    try {
      const ex = await import('@/lib/export');
      const name = ex.fileName(campaign.name);
      if (scope === 'sizes')
        ex.download(
          await ex.exportPack(campaign, selectedFormats),
          name + '-sizes.zip',
        );
      else if (scope === 'all' && canvases.length > 1)
        ex.download(
          await ex.exportCanvases(campaign, 'png', selectedIds),
          name + '-designs.zip',
        );
      else
        ex.download(
          await ex.exportPng(campaign.document, format),
          name + '-' + format + '.png',
        );
      toast.success('Your download is ready.');
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
        <div className="export-summary">
          <div className="export-miniature">
            <Poster
              document={campaign.document}
              format={format}
              idPrefix="download-preview"
            />
          </div>
          <div>
            <strong>{campaign.name}</strong>
            <span>
              {FORMATS[format].label} · {size.width} × {size.height}
            </span>
          </div>
        </div>
        <label className="export-field" htmlFor="export-scope">
          <span>Include</span>
          <Choice
            label="Export scope"
            value={scope}
            onChange={setScope}
            items={[
              { value: 'current', label: 'Current design' },
              ...(canvases.length > 1
                ? [{ value: 'all', label: 'Choose designs…' }]
                : []),
              ...(!readyFormats || readyFormats.length > 1
                ? [{ value: 'sizes', label: 'Multiple sizes · ZIP' }]
                : []),
            ]}
          />
        </label>
        {scope === 'all' && canvases.length > 1 && (
          <div className="export-canvas-list" aria-label="Designs to download">
            <button
              className="export-select-all"
              onClick={() =>
                setChecked(
                  selectedIds.length === exportableCanvases.length
                    ? []
                    : exportableCanvases.map((canvas) => canvas.id),
                )
              }
            >
              {selectedIds.length === exportableCanvases.length
                ? 'Clear selection'
                : 'Select all'}
            </button>
            {canvases.map((canvas) => (
              <div className="export-canvas-row" key={canvas.id}>
                <Checkbox
                  aria-label={'Include ' + canvas.name + ' in download'}
                  disabled={!canvas.document.layers.length}
                  checked={selectedIds.includes(canvas.id)}
                  onCheckedChange={(value) =>
                    setChecked((ids) =>
                      value
                        ? [...ids, canvas.id]
                        : ids.filter((id) => id !== canvas.id),
                    )
                  }
                />
                <div className="export-miniature">
                  <Poster
                    document={canvas.document}
                    format={canvas.format}
                    idPrefix={'export-' + canvas.id}
                  />
                </div>
                <span>
                  <strong>{canvas.name}</strong>
                  <small>{FORMATS[canvas.format].label}</small>
                </span>
                <button
                  aria-label={'Download ' + canvas.name}
                  title={'Download PNG'}
                  disabled={busy || !canvas.document.layers.length}
                  onClick={() => {
                    setBusy(true);
                    void import('@/lib/export')
                      .then(async (ex) => {
                        const blob = await ex.exportPng(
                          canvas.document,
                          canvas.format,
                        );
                        ex.download(
                          blob,
                          ex.fileName(campaign.name + '-' + canvas.name) +
                            '.png',
                        );
                        toast.success('Your download is ready.');
                      })
                      .catch((error) => toast.error(error.message))
                      .finally(() => setBusy(false));
                  }}
                >
                  <Download size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
        {scope === 'sizes' && (
          <div className="export-size-options">
            {Object.entries(FORMATS)
              .filter(
                ([key]) =>
                  (key !== 'custom' || campaign.document.customSize) &&
                  (!readyFormats || readyFormats.includes(key as Format)),
              )
              .map(([key, value]) => (
                <label key={key}>
                  <Checkbox
                    checked={formats.includes(key as Format)}
                    onCheckedChange={(checked) =>
                      setFormats((items) =>
                        checked
                          ? [...items, key as Format]
                          : items.filter((item) => item !== key),
                      )
                    }
                  />
                  {value.label}
                  <small>{value.detail}</small>
                </label>
              ))}
          </div>
        )}
        <p className="export-file-note">
          {!campaign.document.layers.length
            ? 'Your poster will be available here once it takes shape.'
            : 'Full-resolution PNG, ready for screens and print.'}
        </p>
        <Button
          className="brand-export export-download"
          disabled={
            busy ||
            (scope !== 'all' && !campaign.document.layers.length) ||
            (scope === 'sizes' && !selectedFormats.length) ||
            (scope === 'all' && canvases.length > 1 && !selectedIds.length)
          }
          onClick={() => void download()}
        >
          {busy ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (
            <Download size={15} />
          )}
          {busy
            ? 'Preparing download…'
            : scope === 'all' && canvases.length > 1
              ? `Download ${selectedIds.length} as ZIP`
              : 'Download'}
        </Button>
    </>
  );
}
