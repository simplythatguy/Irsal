export type Profile = {
  firstName: string;
  email: string;
  mfaEnabled: boolean;
  avatarUrl: string | null;
};
export const PROFILE_UPDATED_EVENT = 'irsal:profile-updated';
export function notifyProfileUpdated(profile: Partial<Profile>) {
  window.dispatchEvent(
    new CustomEvent(PROFILE_UPDATED_EVENT, { detail: profile }),
  );
}
export type AccountResult = Partial<Profile> & {
  error?: string;
  mfaRequired?: boolean;
  qrCode?: string;
  secret?: string;
};
export async function accountRequest(
  path: string,
  body?: unknown,
  method = 'POST',
  signal?: AbortSignal,
): Promise<AccountResult> {
  const response = await fetch('/api/auth/profile' + path, {
    method: body === undefined ? 'GET' : method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal,
  });
  const result = (await response.json()) as AccountResult;
  if (!response.ok)
    throw new Error(result.error ?? 'Your account could not be updated.');
  return result;
}
