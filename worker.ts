import app from 'vinext/server/fetch-handler';
import { processSocialDelivery } from './lib/social-publishing';
import { maintainStorage } from './lib/storage-maintenance';
import { maintainEventPayments } from './lib/event-payment-store';
import { dispatchEventCommunications } from './lib/event-email-dispatcher';
import { contentSecurityPolicy, secureResponse } from './lib/http-security';
import { traceRequest } from './lib/performance-trace';
import {
  generationQueueMessage,
  processGenerationJob,
} from './lib/generation-jobs';

// Keyless local runtime (lib/dev-offline/). Every use sits behind
// import.meta.env.DEV, which Vite inlines as false in production builds,
// removing these branches and the import.
async function offline() {
  const runtime = await import('./lib/dev-offline/install');
  return runtime.installDevOffline() ? runtime : undefined;
}

const worker = {
  async fetch(
    request: Request,
    env: Cloudflare.Env,
    context: ExecutionContext,
  ) {
    const url = new URL(request.url);
    const nonce = btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
    );
    const policy = contentSecurityPolicy(nonce, import.meta.env.DEV);
    const headers = new Headers(request.headers);
    // Never trust a caller-supplied nonce or policy. Vinext uses this policy to
    // nonce its hydration scripts; the layout uses the same trusted nonce.
    headers.set('Content-Security-Policy', policy);
    headers.set('x-irsal-nonce', nonce);
    request = new Request(request, { headers });
    if (import.meta.env.DEV) {
      const local = await (await offline())?.handleOfflineRoute(request);
      if (local) return secureResponse(request, local, policy);
    }
    if (
      !import.meta.env.DEV &&
      (/^\/(?:quality-lab\.html|vinext-client-entry-manifest\.json|\.vite(?:\/.*)?)$/.test(
        url.pathname,
      ) ||
        url.pathname.endsWith('.map'))
    )
      return secureResponse(
        request,
        new Response('Not found.', { status: 404 }),
        policy,
      );
    if (url.hostname === 'www.irsal.ai') {
      url.hostname = 'irsal.ai';
      url.protocol = 'https:';
      return secureResponse(request, Response.redirect(url.href, 308), policy);
    }
    const response = await traceRequest(
      request,
      (env as Cloudflare.Env & { IRSAL_PERFORMANCE_SAMPLE_RATE?: string })
        .IRSAL_PERFORMANCE_SAMPLE_RATE,
      () => app.fetch(request, env, context),
    );
    if (
      request.method === 'DELETE' &&
      url.pathname === '/api/auth/profile/delete' &&
      response.status === 202
    )
      context.waitUntil(maintainStorage());
    if (request.method === 'POST' && response.ok && /^\/api\/events\/(?:public\/[^/]+(?:\/(?:orders|recover|invitation\/accept))?|[^/]+\/(?:communications|(?:messages|invitations)\/[^/]+\/confirm))$/.test(url.pathname))
      context.waitUntil(dispatchEventCommunications());
    return secureResponse(request, response, policy);
  },
  async scheduled(
    _event: ScheduledController,
    _env: Cloudflare.Env,
    context: ExecutionContext,
  ) {
    if (import.meta.env.DEV) await offline();
    context.waitUntil(maintainStorage());
    context.waitUntil(maintainEventPayments());
    context.waitUntil(dispatchEventCommunications());
  },
  async queue(
    batch: MessageBatch<unknown>,
    _env: Cloudflare.Env,
    _context: ExecutionContext,
  ) {
    if (import.meta.env.DEV) await offline();
    for (const message of batch.messages) {
      if (
        batch.queue.endsWith('-publishing') ||
        batch.queue === 'irsal-publishing-local'
      ) {
        const body = message.body as { id?: unknown; kind?: unknown } | null;
        if (
          !body ||
          typeof body.id !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(body.id) ||
          !['publish', 'sync'].includes(String(body.kind))
        ) {
          message.ack();
          continue;
        }
        try {
          await processSocialDelivery(body.id);
          message.ack();
        } catch {
          message.retry({ delaySeconds: 60 });
        }
        continue;
      }
      let job;
      try {
        job = generationQueueMessage(message.body);
      } catch {
        console.error('Discarding an invalid generation queue message.');
        message.ack();
        continue;
      }
      try {
        const outcome = await processGenerationJob(job.id);
        if (outcome === 'retry') message.retry({ delaySeconds: 60 });
        else message.ack();
      } catch {
        console.error('Generation queue processing will retry.');
        message.retry({ delaySeconds: 60 });
      }
    }
  },
};
export default worker;
