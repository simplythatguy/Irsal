'use client';
import { useState, type Dispatch, type SetStateAction } from 'react';
import Image from 'next/image';
import { LoaderCircle, Plus, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/client';
import type { BrandKit } from '@/lib/campaign-brand';

async function logoTone(
  file: File,
): Promise<'light' | 'dark' | 'mixed' | 'unknown'> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(bitmap.width, 96);
    canvas.height = Math.min(bitmap.height, 96);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return 'unknown';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let visible = 0,
      transparent = 0,
      dark = 0,
      light = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      if (alpha < 128) {
        transparent++;
        continue;
      }
      visible++;
      const luminance =
        (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) /
        255;
      if (luminance < 0.35) dark++;
      if (luminance > 0.75) light++;
    }
    if (visible < 12 || transparent < canvas.width * canvas.height * 0.03)
      return 'unknown';
    if (dark / visible >= 0.75) return 'dark';
    if (light / visible >= 0.75) return 'light';
    return 'mixed';
  } catch {
    return 'unknown';
  }
}

function ColorField({
  value,
  label,
  onChange,
  onRemove,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="campaign-color">
      <input
        type="color"
        aria-label={`${label} picker`}
        value={/^#[a-f\d]{6}$/i.test(value) ? value : '#000000'}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
      />
      <input
        aria-label={label}
        value={value}
        pattern="#[a-fA-F0-9]{6}"
        required
        maxLength={7}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        aria-label={`Remove ${label.toLowerCase()}`}
        onClick={onRemove}
      >
        <X size={14} />
      </button>
    </div>
  );
}
export function CampaignBrandFields({
  value,
  onChange,
  disabled,
  onUploading,
}: {
  value: BrandKit;
  onChange: Dispatch<SetStateAction<BrandKit>>;
  disabled: boolean;
  onUploading: (busy: boolean) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  async function upload(
    files: FileList | null,
    kind: 'icon' | 'logo' | 'variant' | 'sponsor',
  ) {
    if (!files?.length || uploading || disabled) return;
    setUploadError('');
    if (
      kind === 'variant' &&
      (value.logoVariants?.length ?? 0) + files.length > 12
    ) {
      setUploadError('You can add up to 12 logo variants.');
      return;
    }
    setUploading(true);
    onUploading(true);
    try {
      for (const file of Array.from(files)) {
        const tone =
          kind === 'logo' || kind === 'variant'
            ? await logoTone(file)
            : undefined;
        const form = new FormData();
        form.append('file', file);
        const asset = await api<{ url: string; name: string }>('/api/assets', {
          method: 'POST',
          body: form,
        });
        onChange((current) => {
          const uploaded = {
            url: asset.url,
            name: asset.name,
            ...(tone ? { tone } : {}),
          };
          if (kind === 'icon') return { ...current, icon: uploaded };
          if (kind === 'logo') return { ...current, logo: uploaded };
          if (kind === 'variant')
            return {
              ...current,
              logoVariants: [
                ...(current.logoVariants ?? []),
                { ...uploaded, usage: '' },
              ],
            };
          return {
            ...current,
            sponsorLogos: [...current.sponsorLogos, uploaded],
          };
        });
      }
    } catch (error) {
      setUploadError((error as Error).message);
    } finally {
      setUploading(false);
      onUploading(false);
    }
  }
  const logos = [
    ...(value.icon ? [{ ...value.icon, kind: 'icon' as const }] : []),
    ...(value.logo ? [{ ...value.logo, kind: 'logo' as const }] : []),
    ...(value.logoVariants ?? []).map((logo, index) => ({
      ...logo,
      kind: 'variant' as const,
      variantIndex: index,
    })),
    ...value.sponsorLogos.map((logo, index) => ({
      ...logo,
      kind: 'sponsor' as const,
      sponsorIndex: index,
    })),
  ];
  return (
    <fieldset
      className="campaign-brand-fields"
      disabled={disabled || uploading}
    >
      <legend>
        Brand assets <span className="optional-label">Optional</span>
      </legend>
      <div className="campaign-palette">
        <span>Primary color</span>
        {value.primaryColor ? (
          <ColorField
            value={value.primaryColor}
            label="Primary color"
            onChange={(primaryColor) =>
              onChange((kit) => ({ ...kit, primaryColor }))
            }
            onRemove={() =>
              onChange((kit) => ({ ...kit, primaryColor: undefined }))
            }
          />
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              onChange((kit) => ({ ...kit, primaryColor: '#FF4500' }))
            }
          >
            <Plus size={14} /> Add primary color
          </Button>
        )}
      </div>
      <div className="campaign-palette">
        <span>Secondary colors</span>
        <div className="campaign-color-list">
          {value.secondaryColors.map((color, index) => (
            <ColorField
              key={index}
              value={color}
              label={`Secondary color ${index + 1}`}
              onChange={(next) =>
                onChange((kit) => ({
                  ...kit,
                  secondaryColors: kit.secondaryColors.map((item, i) =>
                    i === index ? next : item,
                  ),
                }))
              }
              onRemove={() =>
                onChange((kit) => ({
                  ...kit,
                  secondaryColors: kit.secondaryColors.filter(
                    (_, i) => i !== index,
                  ),
                }))
              }
            />
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange((kit) => ({
              ...kit,
              secondaryColors: [...kit.secondaryColors, '#FFFFFF'],
            }))
          }
        >
          <Plus size={14} /> Add secondary color
        </Button>
      </div>
      <div className="campaign-palette campaign-logo-section">
        <span>Logos</span>
        <div className="campaign-logo-uploads">
          <label className="campaign-upload">
            {uploading ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <Upload size={15} />
            )}
            {value.icon ? 'Replace company icon' : 'Upload company icon'}
            <input
              type="file"
              aria-label="Upload company icon"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                void upload(e.target.files, 'icon');
                e.target.value = '';
              }}
            />
          </label>
          <label className="campaign-upload">
            <Upload size={15} />
            {value.logo ? 'Replace main logo' : 'Upload main logo'}
            <input
              type="file"
              aria-label="Upload main company logo"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                void upload(e.target.files, 'logo');
                e.target.value = '';
              }}
            />
          </label>
          <label className="campaign-upload">
            <Plus size={15} /> Add logo variants
            <input
              type="file"
              aria-label="Add company logo variants"
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                void upload(e.target.files, 'variant');
                e.target.value = '';
              }}
            />
          </label>
          <label className="campaign-upload">
            <Plus size={15} /> Add sponsor logos
            <input
              type="file"
              aria-label="Upload sponsor logos"
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                void upload(e.target.files, 'sponsor');
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      {uploadError && (
        <p className="campaign-brand-error" role="alert">
          {uploadError}
        </p>
      )}
      <small>
        PNG, JPEG or WebP, up to 10 MB each. Transparent PNG works well.
      </small>
      {!!logos.length && (
        <div className="campaign-logos">
          {logos.map((logo, index) => (
            <div key={logo.url + index}>
              <Image
                src={logo.url}
                alt={logo.name}
                width={48}
                height={48}
                unoptimized
              />
              <span>
                {logo.kind === 'icon'
                  ? 'Company icon'
                  : logo.kind === 'logo'
                    ? 'Main company logo'
                    : logo.kind === 'variant'
                      ? 'Logo variant'
                      : 'Sponsor'}
                <small>{logo.name}</small>
                {(logo.kind === 'logo' || logo.kind === 'variant') && (
                  <select
                    className="campaign-logo-usage"
                    aria-label={`Colors in ${logo.name}`}
                    value={logo.tone ?? 'unknown'}
                    onChange={(event) => {
                      const tone = event.target.value as
                        | 'light'
                        | 'dark'
                        | 'mixed'
                        | 'unknown';
                      onChange((kit) =>
                        logo.kind === 'logo'
                          ? {
                              ...kit,
                              logo: kit.logo
                                ? { ...kit.logo, tone }
                                : undefined,
                            }
                          : {
                              ...kit,
                              logoVariants: (kit.logoVariants ?? []).map(
                                (item, i) =>
                                  i === logo.variantIndex
                                    ? { ...item, tone }
                                    : item,
                              ),
                            },
                      );
                    }}
                  >
                    <option value="unknown">Logo colors unknown</option>
                    <option value="light">Mostly light logo</option>
                    <option value="dark">Mostly dark logo</option>
                    <option value="mixed">Mixed color logo</option>
                  </select>
                )}
                {(logo.kind === 'logo' || logo.kind === 'variant') && (
                  <input
                    className="campaign-logo-usage"
                    aria-label={`When to use ${logo.name}`}
                    placeholder="When to use it, e.g. on dark backgrounds"
                    maxLength={300}
                    value={logo.usage ?? ''}
                    onChange={(event) =>
                      onChange((kit) =>
                        logo.kind === 'logo'
                          ? {
                              ...kit,
                              logo: kit.logo
                                ? { ...kit.logo, usage: event.target.value }
                                : undefined,
                            }
                          : {
                              ...kit,
                              logoVariants: (kit.logoVariants ?? []).map(
                                (item, i) =>
                                  i === logo.variantIndex
                                    ? { ...item, usage: event.target.value }
                                    : item,
                              ),
                            },
                      )
                    }
                  />
                )}
              </span>
              <button
                type="button"
                aria-label={`Remove ${logo.kind === 'icon' ? 'company icon' : logo.kind === 'logo' ? 'company logo' : logo.kind === 'variant' ? 'logo variant ' + logo.name : 'sponsor ' + logo.name}`}
                onClick={() =>
                  onChange((kit) => {
                    if (logo.kind === 'icon')
                      return { ...kit, icon: undefined };
                    if (logo.kind === 'logo')
                      return { ...kit, logo: undefined };
                    if (logo.kind === 'variant')
                      return {
                        ...kit,
                        logoVariants: (kit.logoVariants ?? []).filter(
                          (_, i) => i !== logo.variantIndex,
                        ),
                      };
                    return {
                      ...kit,
                      sponsorLogos: kit.sponsorLogos.filter(
                        (_, i) => i !== logo.sponsorIndex,
                      ),
                    };
                  })
                }
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </fieldset>
  );
}
