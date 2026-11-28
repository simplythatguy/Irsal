import { z } from 'zod';
import { ACCESS_DENIED, normalizeEmail } from '@/lib/auth-policy';
import { isApprovedEmail, rateLimit, workos } from '@/lib/auth';
import { ApiError, failure, readJson } from '@/lib/server';

export async function POST(request: Request) {
  try {
    const input = z
      .object({ email: z.string().trim().pipe(z.email().max(254)) })
      .parse(await readJson(request));
    const email = normalizeEmail(input.email);
    await rateLimit(
      `send:ip:${request.headers.get('cf-connecting-ip') ?? 'local'}`,
      10,
      600,
    );
    if (!(await isApprovedEmail(email))) throw new ApiError(ACCESS_DENIED, 403);
    await rateLimit(`send:email:${email}`, 3, 600);
    const client = workos();
    const users = await client.userManagement.listUsers({ email });
    if (!users.data.length) await client.userManagement.createUser({ email });
    // WorkOS delivers the code. Never return its API response (which contains it).
    await client.userManagement.createMagicAuth({ email });
    return Response.json(
      { sent: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof ApiError || error instanceof z.ZodError)
      return failure(error);
    return failure(
      new ApiError(
        'The sign-in email could not be sent. Please try again.',
        502,
      ),
    );
  }
}
