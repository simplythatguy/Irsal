import { z } from 'zod';
import { runtimeEnv } from './server';

const emailEnvironmentSchema = z.object({
  EMAIL_PROVIDER: z.literal('resend').optional(),
  EMAIL_SENDING_ENABLED: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_DOMAIN_ID: z.uuid().optional(),
  EMAIL_FROM: z.email().optional(),
  EMAIL_PUBLIC_BASE_URL: z.url().optional(),
  EMAIL_CAPABILITY_KEY: z.string().optional(),
});
export type EmailConfiguration = {
  enabled: boolean;
  key: string;
  domainId: string;
  from: string;
  origin: string;
  encryptionKey: string;
};
export function emailConfiguration(): EmailConfiguration {
  const parsed = emailEnvironmentSchema.safeParse(runtimeEnv());
  const value = parsed.success ? parsed.data : {};
  let origin = '';
  try {
    const url = new URL(value.EMAIL_PUBLIC_BASE_URL ?? '');
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      origin = url.origin;
  } catch {
    /* Missing configuration keeps sending disabled. */
  }
  const encryptionKey = value.EMAIL_CAPABILITY_KEY ?? '';
  let validKey = false;
  try {
    validKey = atob(encryptionKey).length === 32;
  } catch {
    /* Invalid key. */
  }
  const key = value.RESEND_API_KEY ?? '',
    domainId = value.RESEND_DOMAIN_ID ?? '',
    from = value.EMAIL_FROM ?? '';
  return {
    enabled:
      value.EMAIL_PROVIDER === 'resend' &&
      value.EMAIL_SENDING_ENABLED === 'true' &&
      key.startsWith('re_') &&
      key.length > 10 &&
      !!domainId &&
      !!from &&
      !!origin &&
      validKey,
    key,
    domainId,
    from,
    origin,
    encryptionKey,
  };
}
export function emailConfigurationDiagnostic() {
  const config = emailConfiguration();
  return {
    provider: 'resend',
    configured: config.enabled,
    sending: config.enabled ? 'requires_verified_sender' : 'disabled',
    deliveryVerified: false,
  };
}

export const providerEmailSchema = z
  .object({
    from: z.email(),
    to: z.tuple([z.email()]),
    subject: z.string().min(1).max(200),
    text: z.string().min(1).max(16000),
  })
  .strict();
export type ProviderEmail = z.infer<typeof providerEmailSchema>;
export type EmailSendResult =
  | { kind: 'accepted'; id: string }
  | { kind: 'rejected'; reason: string }
  | { kind: 'unknown'; reason: string };
async function providerRead(config: EmailConfiguration, path: string) {
  const response = await fetch('https://api.resend.com/' + path, {
    headers: { Authorization: 'Bearer ' + config.key },
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (response.status >= 300 && response.status < 400)
    await response.body?.cancel();
  return response;
}
export async function verifyEmailSender(config: EmailConfiguration) {
  if (!config.enabled) return false;
  try {
    const response = await providerRead(config, 'domains/' + config.domainId);
    if (!response.ok) return false;
    const domain = z
      .object({
        id: z.string(),
        name: z.string(),
        status: z.string(),
        click_tracking: z.boolean(),
        open_tracking: z.boolean(),
        capabilities: z.object({ sending: z.string() }),
      })
      .safeParse(await response.json());
    return (
      domain.success &&
      domain.data.id === config.domainId &&
      domain.data.name.toLowerCase() ===
        config.from.split('@')[1].toLowerCase() &&
      domain.data.status === 'verified' &&
      domain.data.capabilities.sending === 'enabled' &&
      !domain.data.click_tracking &&
      !domain.data.open_tracking
    );
  } catch {
    return false;
  }
}
export async function sendProviderEmail(
  config: EmailConfiguration,
  email: ProviderEmail,
  idempotencyKey: string,
): Promise<EmailSendResult> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.key,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(email),
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    // Workers supports manual/follow only; redirects cannot confirm acceptance.
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      return { kind: 'unknown', reason: 'Email acceptance is unconfirmed.' };
    }
    if (response.ok) {
      const result = z
        .object({ id: z.uuid() })
        .safeParse(await response.json());
      return result.success
        ? { kind: 'accepted', id: result.data.id }
        : {
            kind: 'unknown',
            reason: 'The provider response could not confirm acceptance.',
          };
    }
    // Timeouts, conflicts, rate limits and server errors may follow an accepted request.
    if ([400, 401, 403, 404, 405, 413, 422].includes(response.status))
      return {
        kind: 'rejected',
        reason: 'The email provider rejected this request.',
      };
    return { kind: 'unknown', reason: 'Email acceptance is unconfirmed.' };
  } catch {
    return { kind: 'unknown', reason: 'Email acceptance is unconfirmed.' };
  }
}
export async function readProviderEmail(
  config: EmailConfiguration,
  id: string,
) {
  if (!z.uuid().safeParse(id).success) return null;
  try {
    const response = await providerRead(config, 'emails/' + id);
    if (!response.ok) return null;
    const result = z
      .object({
        id: z.uuid(),
        from: z.string(),
        to: z.array(z.string()),
        subject: z.string(),
        last_event: z.string(),
      })
      .safeParse(await response.json());
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
