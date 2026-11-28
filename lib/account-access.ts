import { ApiError, database } from './server';
import { normalizeEmail, type StudioUser } from './auth-policy';

export async function assertEmailAvailable(email: string, user: StudioUser) {
  const existing = await database()
    .prepare('SELECT id FROM studio_users WHERE email=?')
    .bind(normalizeEmail(email))
    .first<{ id: string }>();
  if (existing && existing.id !== user.id)
    throw new ApiError('That email is already in use.', 409);
}

export async function transferVerifiedEmail(
  user: StudioUser,
  verified: { id: string; email: string; emailVerified: boolean },
  expectedEmail: string,
) {
  const email = normalizeEmail(expectedEmail);
  if (
    verified.id !== user.workosId ||
    !verified.emailVerified ||
    normalizeEmail(verified.email) !== email
  )
    throw new ApiError('Email verification could not be completed.', 400);
  await assertEmailAvailable(email, user);
  const result = await database()
    .prepare(
      'UPDATE studio_users SET email=? WHERE id=? AND workos_id=? AND enabled=1',
    )
    .bind(email, user.id, user.workosId)
    .run();
  if (result.meta.changes !== 1)
    throw new ApiError('Your account no longer has access.', 403);
}
