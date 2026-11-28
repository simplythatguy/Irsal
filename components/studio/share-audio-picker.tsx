'use client';
import { useId, useRef, useState } from 'react';
import { Heart, LoaderCircle, Pause, Play, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useCachedRead } from '@/hooks/use-cached-read';
import { api } from '@/lib/client';
import { useReadCache } from './read-cache';
import { ChoiceSelect } from './choice-select';
import { shareAudioRows, type ShareAudioLibrary } from '@/lib/share-audio';
import type { SocialAccount, SocialOptions } from '@/lib/social-contract';

export function ShareAudioPicker({
  account,
  options,
  onChange,
  disabled,
}: {
  account: SocialAccount;
  options: SocialOptions;
  onChange: (patch: Partial<SocialOptions>) => void;
  disabled: boolean;
}) {
  const automaticId = useId();
  const cache = useReadCache();
  const params = new URLSearchParams({ account: account.id });
  if (options.musicCountry) params.set('country', options.musicCountry);
  const url = '/api/social/audio?' + params;
  const library = useCachedRead<ShareAudioLibrary>(url);
  const [capability, setCapability] = useState({
    accountId: account.id,
    supported: false,
  });
  const supported =
    library.data?.supported ??
    (capability.accountId === account.id && capability.supported);
  if (capability.accountId !== account.id || capability.supported !== supported)
    setCapability({ accountId: account.id, supported });
  const [query, setQuery] = useState(''),
    [favoritesOnly, setFavoritesOnly] = useState(false),
    [saving, setSaving] = useState(''),
    [playing, setPlaying] = useState(''),
    [error, setError] = useState('');
  const audio = useRef<HTMLAudioElement>(null),
    lock = useRef(false);
  const favorites = library.data?.favorites ?? [];
  const tracks = shareAudioRows(library.data).filter(
    (track) =>
      (track.available || favoritesOnly) &&
      (!favoritesOnly || favorites.includes(track.id)) &&
      `${track.name} ${track.artist}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  async function favorite(id: string) {
    if (lock.current) return;
    lock.current = true;
    setSaving(id);
    setError('');
    try {
      const next = !favorites.includes(id);
      await api('/api/social/audio', {
        method: 'PUT',
        body: JSON.stringify({
          accountId: account.id,
          id,
          favorite: next,
          country: options.musicCountry,
        }),
      });
      cache.invalidatePrefix('/api/social/audio?');
      if (library.data)
        cache.remember(url, {
          ...library.data,
          favorites: next
            ? [...favorites, id]
            : favorites.filter((f) => f !== id),
        });
      await library.load();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      lock.current = false;
      setSaving('');
    }
  }
  async function preview(id: string) {
    if (!audio.current) return;
    if (playing === id) {
      audio.current.pause();
      setPlaying('');
      return;
    }
    audio.current.src = url + '&preview=' + encodeURIComponent(id);
    try {
      await audio.current.play();
      setPlaying(id);
      setError('');
    } catch {
      setPlaying('');
      setError('This track’s preview could not be played.');
    }
  }
  return (
    <div className="share-audio-picker">
      <label htmlFor={automaticId} className="share-check">
        <Checkbox
          id={automaticId}
          disabled={disabled || options.commercialContentType !== 'none'}
          checked={options.autoAddMusic === true}
          onCheckedChange={(checked) =>
            onChange({ autoAddMusic: checked, musicSoundId: undefined })
          }
        />
        Let TikTok choose music
      </label>
      {supported && (
        <>
          <ChoiceSelect
            aria-label="Music country chart"
            value={options.musicCountry ?? ''}
            disabled={disabled}
            onValueChange={(musicCountry) =>
              onChange({ musicCountry: musicCountry || undefined })
            }
            items={[
              { value: '', label: 'Default chart' },
              { value: 'CA', label: 'Canada' },
              { value: 'US', label: 'United States' },
              { value: 'GB', label: 'United Kingdom' },
              { value: 'AU', label: 'Australia' },
              { value: 'IN', label: 'India' },
              { value: 'SA', label: 'Saudi Arabia' },
              { value: 'AE', label: 'United Arab Emirates' },
            ]}
          />
          <div className="share-audio-search">
            <Input
              aria-label="Search music"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search music"
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Show favorite tracks"
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly((value) => !value)}
            >
              <Heart size={18} fill={favoritesOnly ? 'currentColor' : 'none'} />
            </Button>
          </div>
        </>
      )}
      {library.data?.supported && (
        <>
          <div className="share-audio-tracks">
            {tracks.map((track) => (
              <div className="share-audio-track" key={track.id}>
                <Button
                  variant="ghost"
                  className="share-track-choice"
                  disabled={disabled || !track.available}
                  aria-pressed={options.musicSoundId === track.id}
                  onClick={() =>
                    onChange({ musicSoundId: track.id, autoAddMusic: false })
                  }
                >
                  <span className="share-track-art">♪</span>
                  <span>
                    {track.name}
                    <small>
                      {track.artist}
                      {track.duration
                        ? ` · ${Math.floor(track.duration / 60)}:${String(Math.round(track.duration % 60)).padStart(2, '0')}`
                        : ''}
                    </small>
                  </span>
                  {options.musicSoundId === track.id && <Check size={16} />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={!!saving}
                  aria-label={`${favorites.includes(track.id) ? 'Remove' : 'Save'} ${track.name} ${favorites.includes(track.id) ? 'from' : 'to'} favorites`}
                  aria-pressed={favorites.includes(track.id)}
                  onClick={() => void favorite(track.id)}
                >
                  {saving === track.id ? (
                    <LoaderCircle className="share-spin" size={16} />
                  ) : (
                    <Heart
                      size={16}
                      fill={
                        favorites.includes(track.id) ? 'currentColor' : 'none'
                      }
                    />
                  )}
                </Button>
                {track.preview && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${playing === track.id ? 'Pause' : 'Preview'} ${track.name}`}
                    onClick={() => void preview(track.id)}
                  >
                    {playing === track.id ? (
                      <Pause size={16} />
                    ) : (
                      <Play size={16} />
                    )}
                  </Button>
                )}
              </div>
            ))}
          </div>
          {!tracks.length && <p className="share-muted">No matching tracks.</p>}
        </>
      )}
      {library.busy && !library.data && (
        <output className="share-local-loading">
          <LoaderCircle size={18} className="share-spin" />
          <span className="sr-only">Loading music</span>
        </output>
      )}
      {(error || library.error) && (
        <p role="alert" className="share-error">
          {error || library.error}
          <Button
            variant="ghost"
            disabled={library.busy}
            onClick={() => void library.load(true)}
          >
            Retry library
          </Button>
        </p>
      )}
      {options.musicSoundId && (
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={() => onChange({ musicSoundId: undefined })}
        >
          Remove selected track
        </Button>
      )}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Provider music samples have no transcript; track names and artists label each preview control. */}
      <audio
        ref={audio}
        onEnded={() => setPlaying('')}
        onError={() => {
          setPlaying('');
          setError('This track’s preview could not be played.');
        }}
      />
    </div>
  );
}
