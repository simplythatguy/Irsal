import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { requireZernioAccount } from './zernio-accounts';
import { zernio, ZernioError } from './zernio';
import { object, objects } from './social-state';
import { safeWebUrl, type SocialAccount } from './social-contract';
import type { ShareAudioLibrary, ShareAudioTrack } from './share-audio';

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const soundId = (value: unknown) =>
  /^\d{1,40}$/.test(text(value)) ? text(value) : '';
const duration = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;

export async function zernioMusicCatalog(
  account: SocialAccount,
  country?: string,
) {
  if (account.provider !== 'zernio' || account.platform !== 'tiktok')
    throw new ApiError('Audio is unavailable for this post type.', 400);
  const result = await zernio(
    `accounts/${encodeURIComponent(account.profileId)}/tiktok/commercial-music${country ? `?countryCode=${encodeURIComponent(country)}` : ''}`,
  );
  if (!Array.isArray(result.tracks))
    throw new ZernioError('The music library could not be read.', 0);
  return objects(result.tracks)
    .slice(0, 100)
    .filter((track) => soundId(track.id));
}

export async function readShareAudio(
  accountId: string,
  country?: string,
): Promise<ShareAudioLibrary> {
  const account = await requireZernioAccount(accountId);
  let catalog;
  try {
    catalog = await zernioMusicCatalog(account, country);
  } catch (error) {
    // Only an explicit account eligibility rejection hides the library. Transient failures stay errors.
    if (
      error instanceof ZernioError &&
      error.providerStatus === 400 &&
      /business.*(app|account)|commercial.*(unavailable|unsupported)|not supported/i.test(
        error.message,
      )
    )
      return { supported: false, tracks: [], favorites: [] };
    throw error;
  }
  const tracks: ShareAudioTrack[] = catalog.map((track) => {
    const clip = object(track.clip);
    return {
      id: text(track.id),
      name: text(track.name).slice(0, 200),
      artist: text(track.artist).slice(0, 200),
      duration: duration(track.durationSec),
      preview: !!safeWebUrl(text(track.previewUrl)),
      ...(soundId(clip.id)
        ? {
            excerpt: {
              id: text(clip.id),
              duration: duration(clip.durationSec),
              preview: !!safeWebUrl(text(clip.previewUrl)),
            },
          }
        : {}),
    };
  });
  const rows = await database()
    .prepare(
      "SELECT sound_id FROM social_audio_favorites WHERE owner_id=? AND platform='tiktok' ORDER BY created_at DESC LIMIT 100",
    )
    .bind(requestUser().id)
    .all<{ sound_id: string }>();
  return {
    supported: true,
    tracks,
    favorites: rows.results.map((row) => row.sound_id),
  };
}

export async function favoriteShareAudio(
  accountId: string,
  id: string,
  favorite: boolean,
  country?: string,
) {
  const account = await requireZernioAccount(accountId);
  if (favorite) {
    const catalog = await zernioMusicCatalog(account, country);
    if (
      !catalog.some((track) => track.id === id || object(track.clip).id === id)
    )
      throw new ApiError('Choose a track available in this account’s library.');
    const count = await database()
      .prepare(
        'SELECT count(*)::int AS n FROM social_audio_favorites WHERE owner_id=?',
      )
      .bind(requestUser().id)
      .first<{ n: number }>();
    if ((count?.n ?? 0) >= 100)
      throw new ApiError('Remove a favorite before saving another track.');
    await database()
      .prepare(
        "INSERT INTO social_audio_favorites(owner_id,platform,sound_id) VALUES(?,'tiktok',?) ON CONFLICT DO NOTHING",
      )
      .bind(requestUser().id, id)
      .run();
  } else
    await database()
      .prepare(
        "DELETE FROM social_audio_favorites WHERE owner_id=? AND platform='tiktok' AND sound_id=?",
      )
      .bind(requestUser().id, id)
      .run();
  return { id, favorite };
}

export async function previewShareAudio(
  accountId: string,
  id: string,
  country?: string,
) {
  const account = await requireZernioAccount(accountId),
    catalog = await zernioMusicCatalog(account, country);
  const track = catalog.find(
    (track) => track.id === id || object(track.clip).id === id,
  );
  const candidate = track?.id === id ? track : object(track?.clip);
  const url = safeWebUrl(text(candidate?.previewUrl));
  if (!url) throw new ApiError('This track has no preview.', 404);
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    ![
      'tiktokcdn.com',
      'tiktokcdn-us.com',
      'tiktokcdn-eu.com',
      'tiktokv.com',
      'muscdn.com',
      'byteoversea.com',
      'ibytedtos.com',
    ].some(
      (host) =>
        parsed.hostname === host || parsed.hostname.endsWith('.' + host),
    )
  )
    throw new ApiError('This track’s preview host is unavailable.', 503);
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const type = response.headers.get('content-type')?.split(';')[0] ?? '';
  if (
    !response.ok ||
    ![
      'audio/mpeg',
      'audio/mp4',
      'audio/aac',
      'audio/ogg',
      'video/mp4',
      'application/octet-stream',
    ].includes(type)
  ) {
    await response.body?.cancel();
    throw new ApiError('The preview could not be read.', 502);
  }
  if (Number(response.headers.get('content-length')) > 12_000_000) {
    await response.body?.cancel();
    throw new ApiError('This preview is too large.', 413);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError('The preview is empty.', 502);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.length;
      if (bytes > 12_000_000)
        throw new ApiError('This preview is too large.', 413);
      chunks.push(next.value);
    }
  } finally {
    await reader.cancel();
  }
  return new Response(new Blob(chunks as BlobPart[], { type }), {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
