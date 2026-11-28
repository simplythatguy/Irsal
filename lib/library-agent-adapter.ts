import { api } from './client.ts';
import {
  savedPinInputSchema,
  savedPinUpdateSchema,
  type SavedPin,
} from './event-workspace.ts';
import { shareAudioRows, type ShareAudioLibrary } from './share-audio.ts';
import {
  socialOptionsSchema,
  type SocialAccount,
  type SocialAccountsResponse,
} from './social-contract.ts';
import { studioToolSchemas, type StudioCommand } from './studio-tools.ts';
import { ownedOrganization, ownedTeam } from './workspace-agent-adapter.ts';
import {
  exactFields,
  nativeFailure,
  nativeRead,
  nativeResult,
  nativeScope,
  required,
  reviewNative,
  sameNativeValue,
  saveNativeEvent,
  type NativeOptions,
  type NativePlan,
  type StudioWorkspaceContext,
} from './studio-workspace-native.ts';

type Command = Extract<StudioCommand, { tool: 'manage_library' }>;
type PlaceSource = {
  eventId: string;
  address: SavedPin['address'];
  lat: number;
  lng: number;
};
const sourcesKey = 'studio-library:place-sources';
const pinUrl = (id: string) => '/api/saved-pins/' + encodeURIComponent(id);
const audioUrl = (accountId: string, country?: string) =>
  '/api/social/audio?' +
  new URLSearchParams({ account: accountId, ...(country ? { country } : {}) });
const pinView = (pin: SavedPin) => ({
  id: pin.id,
  revision: pin.revision,
  organizationId: pin.organizationId,
  teamId: pin.teamId,
  label: pin.label,
  address: pin.address,
  lat: pin.lat,
  lng: pin.lng,
});
const q = (value: string) => JSON.stringify(value);
function page<T>(rows: T[], offset = 0) {
  return {
    rows: rows.slice(offset, offset + 10),
    nextOffset: offset + 10 < rows.length ? offset + 10 : null,
    total: rows.length,
  };
}
async function pinFor(
  id: string,
  context: StudioWorkspaceContext,
  options: NativeOptions,
) {
  if (!/^[a-f\d-]{36}$/i.test(id))
    throw Error('Read saved places and use an exact saved pin ID.');
  const pin = await nativeRead<SavedPin>(
    pinUrl(id),
    context,
    options.signal,
    true,
  );
  if (pin.id !== id) throw Error('Saved place identity changed.');
  savedPinUpdateSchema.parse(pin);
  return pin;
}
async function sourceFor(
  id: string,
  eventId: string,
  context: StudioWorkspaceContext,
  options: NativeOptions,
): Promise<Omit<PlaceSource, 'eventId'>> {
  if (id.startsWith('place:')) {
    const source = context.cache
      .peekState<Map<string, PlaceSource>>(sourcesKey)
      ?.get(id);
    if (!source || source.eventId !== eventId)
      throw Error(
        'This place search expired or belongs to another event. Search again.',
      );
    return source;
  }
  return pinFor(id, context, options);
}
async function audioFor(
  accountId: string,
  country: string | undefined,
  context: StudioWorkspaceContext,
  options: NativeOptions,
  fresh = false,
) {
  const response = await nativeRead<SocialAccountsResponse>(
    '/api/accounts',
    context,
    options.signal,
    fresh,
  );
  if (response.error) throw Error(response.error);
  const account = response.accounts.find((account) => account.id === accountId);
  if (
    !account ||
    account.platform !== 'tiktok' ||
    account.provider !== 'zernio' ||
    account.status !== 'active' ||
    account.unavailable
  )
    throw Error(
      'Choose an owned available TikTok account with Commercial Music Library support.',
    );
  const library = await nativeRead<ShareAudioLibrary>(
    audioUrl(accountId, country),
    context,
    options.signal,
    fresh,
  );
  return { account, library };
}
function accountView(account: SocialAccount) {
  return { id: account.id, name: account.name, platform: account.platform };
}
async function readLibrary(
  command: Extract<StudioCommand, { tool: 'read_library' }>,
  options: NativeOptions,
  context: StudioWorkspaceContext,
) {
  const args = studioToolSchemas.read_library.parse(command.args);
  const event = nativeScope(command, options, context);
  const matches = (text: string) =>
    !args.query ||
    text.toLocaleLowerCase().includes(args.query.toLocaleLowerCase());
  if (args.section === 'search_places') {
    exactFields(args, ['section', 'query']);
    if (!args.query?.trim()) throw Error('Supply a venue or address search.');
    const { searchMapPlaces } = await import('./google-maps-client.ts');
    const found = await searchMapPlaces(args.query);
    nativeScope(command, options, context);
    const sources =
      context.cache.peekState<Map<string, PlaceSource>>(sourcesKey) ??
      new Map<string, PlaceSource>();
    const rows = found.slice(0, 5).map((place) => {
      const id = 'place:' + crypto.randomUUID();
      const address = {
        label: place.label,
        lat: place.lat,
        lng: place.lng,
        placeId: place.placeId,
      };
      sources.set(id, {
        eventId: event.id,
        address,
        lat: place.lat,
        lng: place.lng,
      });
      return { sourceId: id, name: place.name, address };
    });
    while (sources.size > 80) sources.delete(sources.keys().next().value!);
    context.cache.rememberState(sourcesKey, sources);
    return nativeResult(
      'completed',
      'Address search results. The point is the returned address anchor, not a verified entrance. Save its sourceId with an explicitly supplied precise point within 5 km, or use the anchor. No social location tag is created.',
      { places: rows },
    );
  }
  if (args.section === 'places') {
    exactFields(args, [
      'section',
      'organizationId',
      'teamId',
      'query',
      'offset',
    ]);
    const group = await ownedOrganization(
      args.organizationId ??
        required(event.campaignId, 'Choose the organization.'),
      context,
      options,
      false,
    );
    if (args.teamId) await ownedTeam(args.teamId, group.id, context, options);
    const params = new URLSearchParams({
      organizationId: group.id,
      ...(args.teamId ? { teamId: args.teamId } : {}),
    });
    const response = await nativeRead<{ pins: SavedPin[] }>(
      '/api/saved-pins?' + params,
      context,
      options.signal,
    );
    if (
      response.pins.some(
        (pin) =>
          pin.organizationId !== group.id ||
          (args.teamId && pin.teamId !== args.teamId),
      )
    )
      throw Error('Saved places changed organization scope.');
    return nativeResult(
      'completed',
      'Owned saved precise places. Use the exact pin ID for reuse, update, move or deletion.',
      page(
        response.pins
          .filter((pin) => matches(pin.label + ' ' + pin.address.label))
          .map(pinView),
        args.offset,
      ),
    );
  }
  exactFields(args, [
    'section',
    'accountId',
    'country',
    'query',
    'favoritesOnly',
    'offset',
  ]);
  const { account, library } = await audioFor(
    required(
      args.accountId,
      'Read connected accounts and choose an exact TikTok account ID.',
    ),
    args.country,
    context,
    options,
  );
  if (!library.supported)
    return nativeResult(
      'unavailable',
      'This account does not currently support the Commercial Music Library.',
    );
  const rows = shareAudioRows(library)
    .filter(
      (track) =>
        (!args.favoritesOnly || library.favorites.includes(track.id)) &&
        matches(track.name + ' ' + track.artist),
    )
    .map((track) => ({
      id: track.id,
      name: track.name,
      artist: track.artist,
      duration: track.duration,
      preview: track.preview && track.available,
      available: track.available,
      favorite: library.favorites.includes(track.id),
    }));
  return nativeResult(
    'completed',
    'Current TikTok Business Commercial Music Library chart and saved favorites. Search filters this bounded chart, not an unrestricted music catalog. Unavailable favorites can be removed but cannot be selected or previewed. No arbitrary trimming or Instagram audio is supported.',
    {
      account: accountView(account),
      country: args.country ?? null,
      ...page(rows, args.offset),
    },
  );
}
async function prepare(
  command: Command,
  options: NativeOptions,
  context: StudioWorkspaceContext,
): Promise<NativePlan> {
  const args = studioToolSchemas.manage_library.parse(command.args);
  const current = structuredClone(nativeScope(command, options, context));
  if (['save_place', 'update_place', 'delete_place'].includes(args.action)) {
    exactFields(
      args,
      args.action === 'save_place'
        ? ['action', 'place']
        : args.action === 'delete_place'
          ? ['action', 'targetId']
          : ['action', 'targetId', 'place'],
    );
    const existing =
      args.action === 'save_place'
        ? null
        : await pinFor(
            required(args.targetId, 'Choose a saved pin ID.'),
            context,
            options,
          );
    if (args.action === 'delete_place') {
      const pin = existing!;
      const group = await ownedOrganization(
        pin.organizationId,
        context,
        options,
        false,
      );
      const team = await ownedTeam(pin.teamId, group.id, context, options);
      return {
        summary: `Permanently delete saved place ${q(pin.label)} from ${q(group.name)}${team ? ` / ${q(team.name)}` : ''}. Address: ${q(pin.address.label)}. Exact point: ${pin.lat}, ${pin.lng}. Existing posts are not deleted.`,
        check: async () => {
          sameNativeValue(pin, await pinFor(pin.id, context, options));
          sameNativeValue(
            group,
            await ownedOrganization(group.id, context, options, false),
          );
          sameNativeValue(
            team,
            await ownedTeam(pin.teamId, group.id, context, options),
          );
        },
        apply: async () => {
          const receipt = await api<{ deleted: string }>(pinUrl(pin.id), {
            method: 'DELETE',
            body: JSON.stringify({ revision: pin.revision }),
          });
          if (receipt.deleted !== pin.id)
            throw Error('Saved place deletion was not confirmed.');
          context.cache.invalidatePrefix('/api/saved-pins');
          context.refreshWorkspace();
          return nativeResult('completed', 'Saved place deleted.', {
            id: pin.id,
          });
        },
      };
    }
    const place = required(
      args.place,
      'Supply the place name, organization and optional team.',
    );
    const group = await ownedOrganization(
      place.organizationId,
      context,
      options,
    );
    const team = await ownedTeam(place.teamId, group.id, context, options);
    const source = place.sourceId
      ? await sourceFor(place.sourceId, current.id, context, options)
      : required(
          existing,
          'Search an address or read a saved place first, then supply its sourceId.',
        );
    const payload = savedPinInputSchema.parse({
      organizationId: group.id,
      teamId: team?.id ?? null,
      label: place.label,
      address: source.address,
      ...(place.point ?? { lat: source.lat, lng: source.lng }),
    });
    return {
      summary: `${existing ? `Update saved place ${q(existing.label)} (${existing.id}), revision ${existing.revision}, to` : 'Save precise place'} ${q(payload.label)} in ${q(group.name)} (${group.id})${team ? ` / ${q(team.name)} (${team.id})` : ', no team'}. Address ${q(payload.address.label)} at ${payload.address.lat}, ${payload.address.lng}; precise point ${payload.lat}, ${payload.lng}. No platform location tag is created.`,
      check: async () => {
        sameNativeValue(
          group,
          await ownedOrganization(group.id, context, options),
        );
        sameNativeValue(
          team,
          await ownedTeam(team?.id ?? null, group.id, context, options),
        );
        if (existing)
          sameNativeValue(
            existing,
            await pinFor(existing.id, context, options),
          );
        if (place.sourceId)
          sameNativeValue(
            source,
            await sourceFor(place.sourceId, current.id, context, options),
          );
      },
      apply: async () => {
        const saved = await api<SavedPin>(
          existing ? pinUrl(existing.id) : '/api/saved-pins',
          {
            method: existing ? 'PUT' : 'POST',
            body: JSON.stringify(
              existing
                ? savedPinUpdateSchema.parse({
                    ...payload,
                    revision: existing.revision,
                  })
                : payload,
            ),
          },
        );
        if (existing && saved.id !== existing.id)
          throw Error('Saved place identity changed during the update.');
        context.cache.invalidatePrefix('/api/saved-pins');
        context.refreshWorkspace();
        return nativeResult(
          'completed',
          'Precise place saved.',
          pinView(saved),
        );
      },
    };
  }
  exactFields(args, ['action', 'audio']);
  const audio = required(
    args.audio,
    'Supply the exact audio account and choices.',
  );
  exactFields(
    audio,
    args.action === 'favorite_audio'
      ? ['accountId', 'country', 'soundId', 'favorite']
      : args.action === 'preview_audio'
        ? ['accountId', 'country', 'soundId']
        : ['accountId', 'country', 'soundId', 'mode', 'destinationId'],
  );
  const { account, library } = await audioFor(
    audio.accountId,
    audio.country,
    context,
    options,
    true,
  );
  if (!library.supported)
    throw Error(
      'This account does not currently support the Commercial Music Library.',
    );
  const track = shareAudioRows(library).find(
    (track) => track.id === audio.soundId,
  );
  const identity = `${q(account.name)} (${account.id}), chart ${audio.country ?? 'default'}`;
  const checkAudio = async () => {
    const latest = await audioFor(
      audio.accountId,
      audio.country,
      context,
      options,
      true,
    );
    sameNativeValue(accountView(account), accountView(latest.account));
    if (!latest.library.supported)
      throw Error('Audio eligibility changed. Read the account again.');
    if (audio.soundId)
      sameNativeValue(
        track,
        shareAudioRows(latest.library).find((row) => row.id === audio.soundId),
      );
    if (args.action === 'favorite_audio')
      sameNativeValue(
        library.favorites.includes(audio.soundId!),
        latest.library.favorites.includes(audio.soundId!),
      );
  };
  if (args.action === 'favorite_audio') {
    const soundId = required(audio.soundId, 'Choose the exact sound ID.');
    const favorite = required(
      audio.favorite,
      'Choose whether to save or remove this favorite.',
    );
    if (favorite ? !track?.available : !library.favorites.includes(soundId))
      throw Error(
        favorite
          ? 'Choose an available sound from this account’s chart.'
          : 'This sound is not a saved favorite.',
      );
    return {
      summary: `${favorite ? 'Save' : 'Remove'} favorite ${q(track?.name ?? soundId)} (sound ${soundId}) for ${identity}. This changes your private favorites only.`,
      check: checkAudio,
      apply: async () => {
        const saved = await api<{ id: string; favorite: boolean }>(
          '/api/social/audio',
          {
            method: 'PUT',
            body: JSON.stringify({
              accountId: account.id,
              id: soundId,
              favorite,
              country: audio.country,
            }),
          },
        );
        if (saved.id !== soundId || saved.favorite !== favorite)
          throw Error('The favorite change was not confirmed.');
        context.cache.invalidatePrefix('/api/social/audio?');
        return nativeResult(
          'completed',
          favorite ? 'Favorite saved.' : 'Favorite removed.',
          saved,
        );
      },
    };
  }
  if (args.action === 'preview_audio') {
    if (!track?.available || !track.preview)
      throw Error('This sound has no supported preview.');
    return {
      summary: `Play the available preview of ${q(track.name)} (${track.id}) from ${identity}. Playback is local and does not select music or publish.`,
      check: checkAudio,
      apply: async () => {
        const { playLibraryPreview } =
          await import('./studio-library-preview.ts');
        await playLibraryPreview(
          audioUrl(account.id, audio.country) +
            '&preview=' +
            encodeURIComponent(track.id),
          options.signal,
        );
        return nativeResult(
          'completed',
          'Audio preview playback started. No sound was selected for publishing.',
        );
      },
    };
  }
  const destinationId = required(
    audio.destinationId,
    'Read the sharing draft and choose its exact destination ID.',
  );
  const destination = required(
    current.destinations.find((row) => row.id === destinationId),
    'This sharing destination is no longer in the event.',
  );
  if (
    destination.accountId !== account.id ||
    destination.platform !== 'tiktok' ||
    !['post', 'carousel'].includes(destination.options?.postType ?? 'post') ||
    destination.placement !== 'post'
  )
    throw Error(
      'Choose a TikTok photo Post or Carousel belonging to this account.',
    );
  const mode = required(audio.mode, 'Choose sound, automatic or none.');
  if (mode === 'sound' && !track?.available)
    throw Error('Choose an available sound from this account’s current chart.');
  if (mode !== 'sound' && audio.soundId)
    throw Error('Only sound mode accepts a sound ID.');
  if (
    mode === 'automatic' &&
    destination.options?.commercialContentType !== 'none'
  )
    throw Error(
      'Automatic music requires explicitly noncommercial content. Choose a Commercial Music Library track for commercial content.',
    );
  const nextOptions = socialOptionsSchema.parse({
    ...destination.options,
    autoAddMusic: mode === 'automatic',
    musicSoundId: mode === 'sound' ? audio.soundId : undefined,
    musicCountry: audio.country,
    contentPreviewConfirmed: false,
    previewBasis: undefined,
    expressConsentGiven: false,
  });
  return {
    summary: `Set music for destination ${destination.id} (${destination.options?.postType ?? 'post'}) on ${identity}: ${mode === 'sound' ? `${q(track!.name)} (${track!.id})` : mode}. This saves the draft, clears its previous media/consent review, and does not publish.`,
    check: checkAudio,
    apply: async () => {
      const saved = await saveNativeEvent(context, current, (event) => ({
        ...event,
        destinations: event.destinations.map((row) =>
          row.id === destination.id ? { ...row, options: nextOptions } : row,
        ),
      }));
      return nativeResult(
        'completed',
        'Sound options saved to the exact sharing destination. Review is required before publishing.',
        {
          eventId: saved.id,
          destinationId: destination.id,
          mode,
          soundId: mode === 'sound' ? audio.soundId : null,
        },
      );
    },
  };
}
export async function executeLibraryCommand(
  command: StudioCommand,
  options: NativeOptions,
  context: StudioWorkspaceContext,
) {
  try {
    nativeScope(command, options, context, false);
    if (command.tool === 'read_library') {
      const result = await readLibrary(command, options, context);
      nativeScope(command, options, context);
      return result;
    }
    if (command.tool !== 'manage_library')
      return nativeResult(
        'unavailable',
        'This adapter handles library actions only.',
      );
    if (command.args.action === 'reuse_place') {
      const args = studioToolSchemas.manage_library.parse(command.args);
      exactFields(args, ['action', 'targetId']);
      const pin = await pinFor(
        required(args.targetId, 'Choose a saved pin ID.'),
        context,
        options,
      );
      nativeScope(command, options, context);
      return nativeResult(
        'completed',
        'Saved precise place resolved for this conversation. Its coordinates can be reused as the source of another saved place. No event-wide location or provider tag has been assigned.',
        pinView(pin),
      );
    }
    return await reviewNative(command, options, context, () =>
      prepare(command, options, context),
    );
  } catch (cause) {
    return nativeFailure(cause, options);
  }
}
