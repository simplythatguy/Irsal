export type ShareAudioTrack = {
  id: string;
  name: string;
  artist: string;
  duration: number | null;
  preview: boolean;
  artwork?: string;
  excerpt?: { id: string; duration: number | null; preview: boolean };
};
export type ShareAudioLibrary = {
  supported: boolean;
  tracks: ShareAudioTrack[];
  favorites: string[];
};

/** Saved IDs remain removable even after their track leaves the current chart. */
export function shareAudioRows(library: ShareAudioLibrary | null | undefined) {
  const rows = new Map<string, ShareAudioTrack & { available: boolean }>();
  for (const track of library?.tracks ?? []) {
    rows.set(track.id, { ...track, available: true });
    if (track.excerpt && track.excerpt.id !== track.id)
      rows.set(track.excerpt.id, {
        ...track,
        id: track.excerpt.id,
        name: `${track.name} · ${track.excerpt.duration ?? 'Short'}s excerpt`,
        duration: track.excerpt.duration,
        preview: track.excerpt.preview,
        available: true,
      });
  }
  for (const id of library?.favorites ?? [])
    if (!rows.has(id))
      rows.set(id, {
        id,
        name: 'Saved track · ' + id,
        artist: 'Unavailable in this chart',
        duration: null,
        preview: false,
        available: false,
      });
  return [...rows.values()];
}

export type ShareRecipients = {
  choices: { id: string; name: string }[];
  nextCursor: string | null;
};
