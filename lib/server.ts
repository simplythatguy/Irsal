import { env } from 'cloudflare:workers';
import { ZodError } from 'zod';
import { hasRequestUser } from './request-user';
import { connectPostgres } from './postgres';
import { ApiError, readRequestJson } from './http-security';
import { measureStage } from './performance-trace.ts';
export { ApiError, checkOrigin, readRequestBytes } from './http-security';
export const runtimeEnv = () =>
  env as Cloudflare.Env & {
    DATABASE_URL?: string;
    EMAIL_PROVIDER?: string;
    EMAIL_SENDING_ENABLED?: string;
    RESEND_API_KEY?: string;
    RESEND_DOMAIN_ID?: string;
    EMAIL_FROM?: string;
    EMAIL_PUBLIC_BASE_URL?: string;
    EMAIL_CAPABILITY_KEY?: string;
    TYPESAFE_API_KEY?: string;
    TYPESAFE_MODEL?: string;
    TYPESAFE_MODE?: string;
    WORKOS_API_KEY?: string;
    WORKOS_CLIENT_ID?: string;
    WORKOS_COOKIE_PASSWORD?: string;
    GEMINI_API_KEY?: string;
    GEMINI_MODEL?: string;
    GEMINI_DESIGN_MODEL?: string;
    GEMINI_IMAGE_MODEL?: string;
    TEXT_PROVIDER?: string;
    COPY_PROVIDER?: string;
    DIRECTION_PROVIDER?: string;
    GEMINI_COPY_MODEL?: string;
    GEMINI_COPY_THINKING_LEVEL?: string;
    GEMINI_DIRECTION_MODEL?: string;
    GEMINI_DIRECTION_THINKING_LEVEL?: string;
    IMAGE_PROVIDER?: string;
    RUNWARE_API_KEY?: string;
    RUNWARE_IMAGE_MODEL?: string;
    RUNWARE_IMAGE_EDIT_MODEL?: string;
    POSTER_TASTE_RELEASE?: string;
    POSTER_TASTE_DIRECTION_MODEL?: string;
    POSTER_PROMPT_MODEL?: string;
    POSTER_PROMPT_SERVICE_TIER?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    OPENAI_DESIGN_MODEL?: string;
    OPENAI_REVIEW_MODEL?: string;
    OPENAI_REASONING_EFFORT?: string;
    OPENAI_SERVICE_TIER?: string;
    OPENAI_IMAGE_MODEL?: string;
    OPENAI_IMAGE_EDIT_MODEL?: string;
    XAI_API_KEY?: string;
    XAI_VOICE_MODEL?: string;
    XAI_REALTIME_VOICE?: string;
    XAI_AGENT_ID?: string;
    STUDIO_HUMAN_NAME?: string;
    STUDIO_HUMAN_PHONE?: string;
    POSTPROXY_API_KEY?: string;
    POSTPROXY_PROFILE_GROUP_ID?: string;
    POSTPROXY_ENVIRONMENT?: 'sandbox' | 'live';
    POSTPROXY_WEBHOOK_SECRET?: string;
    SOCIAL_PROVIDER?: 'postproxy' | 'zernio';
    ZERNIO_API_KEY?: string;
    ZERNIO_PROFILE_ID?: string;
    ZERNIO_WEBHOOK_SECRET?: string;
    ZERNIO_SANDBOX_OWNER_ID?: string;
    SOCIAL_MEDIA_SIGNING_KEY?: string;
    PUBLISH_QUEUE?: Queue<{ id: string; kind?: 'sync' | 'publish' }>;
    PUBLIC_MEDIA_BASE_URL?: string;
    GENERATION_QUEUE?: Queue<{ id: string }>;
    IRSAL_DEV_OFFLINE?: string;
    IRSAL_DEV_SESSION_SECRET?: string;
  };
let offline = false;
/** True only after worker.ts installs the keyless local runtime, which exists
 * in development builds alone (lib/dev-offline/). */
export const devOffline = () => offline;
export function markDevOffline() {
  offline = true;
}
let connected: ReturnType<typeof connectPostgres> | undefined;
let connectionUrl: string | undefined;
export function database() {
  const url = runtimeEnv().DATABASE_URL;
  if (!url)
    throw new ApiError('The studio database is temporarily unavailable.', 503);
  if (!connected || connectionUrl !== url) {
    connected = connectPostgres(url);
    connectionUrl = url;
  }
  return connected;
}
export async function readJson(request: Request) {
  const input = await measureStage('json', () => readRequestJson(request));
  if (hasRequestUser()) {
    const { validateOwnedAssets } = await import('./owned-assets');
    await measureStage('assets', () => validateOwnedAssets(input));
  }
  return input;
}
export function failure(error: unknown) {
  if (error instanceof ZodError)
    return Response.json(
      {
        error:
          'Some details are invalid. Check text lengths and element settings.',
        details: error.issues.slice(0, 3).map((x) => x.path.join('.')),
      },
      { status: 400 },
    );
  if (error instanceof ApiError)
    return Response.json({ error: error.message }, { status: error.status });
  if (
    (error as { code?: string })?.code === 'P0001' &&
    error instanceof Error &&
    error.message ===
      'A checkout or refund is still pending. Reconcile payments before moving, archiving or deleting this event.'
  )
    return Response.json({ error: error.message }, { status: 409 });
  console.error(
    error instanceof Error ? error.message : 'Unexpected studio error',
  );
  return Response.json(
    {
      error: 'Irsal couldn’t finish that request. Please try again.',
    },
    { status: 500 },
  );
}
