import type { Plugin } from 'vite';

// Client code is public. Fail the build if private services or prompt logic
// accidentally become reachable through a browser import.
const privateModule =
  /\/(?:app\/api\/|lib\/(?:server|performance-trace|auth|auth-state|account-access|account-security|oauth|workos-email|owned-assets|asset-storage|postgres|poster-generation|poster-prompt|poster-art-direction|poster-taste-store|design-assets|typesafe|text-provider|copy-provider|gemini|openai-image|openai-structured|runware-image|social|social-media|social-publishing|social-webhook|storage-maintenance|stripe-connect|stripe-payments|event-payment-store|event-finance-store|organizer-payment-store|event-order-store|event-ticketing-store|event-link-store|event-registration-store|event-discovery-store|email-provider|event-email-crypto|event-email-dispatcher|event-communication-store|event-series-store|event-discount-store|event-engagement-store|event-sessions-store)\.ts(?:\?|$))/;

export function clientSecurity(): Plugin {
  return {
    name: 'irsal-client-security',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (this.environment.name !== 'client') return;
      for (const item of Object.values(bundle)) {
        if (item.fileName.endsWith('.map'))
          this.error('Browser source maps must not be published.');
        if (item.type !== 'chunk') continue;
        for (const [id, module] of Object.entries(item.modules)) {
          if (
            module.renderedLength > 0 &&
            privateModule.test(id.replaceAll('\\', '/'))
          )
            this.error(`Server-only module reached a browser bundle: ${id}`);
        }
      }
    },
  };
}
