import { ApiError } from './http-security';

// Opaque seek positions for ordered lists. The time is PostgreSQL's
// timestamptz text, so microsecond ordering survives the round trip.
const time = /^(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,6})?[+-]\d\d(?::\d\d)?|infinity)$/;

export function encodeKeysetCursor(at: unknown, id: unknown) {
  return btoa(String(at) + '|' + String(id))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function decodeKeysetCursor(cursor: string, message: string) {
  try {
    if (cursor.length > 240) throw Error();
    const [at, id, ...rest] = atob(
      cursor.replaceAll('-', '+').replaceAll('_', '/'),
    ).split('|');
    if (rest.length || !time.test(at) || !/^[\w-]{1,80}$/.test(id ?? ''))
      throw Error();
    return { at, id };
  } catch {
    throw new ApiError(message);
  }
}
