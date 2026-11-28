export const ACCESS_DENIED = 'You do not have access.';
export const LEGACY_OWNER_ID = 'irsal-owner';

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export type StudioUser = {
  id: string;
  email: string;
  workosId: string;
};
