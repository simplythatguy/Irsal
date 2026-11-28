import { sites } from '@openai/sites-vite-plugin';
import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/postcss';
import vinext from 'vinext';
import { defineConfig } from 'vite';
import hostingConfig from './.openai/hosting.json';
import { clientSecurity } from './scripts/client-security-plugin.ts';

const { r2 } = hostingConfig;
const isCloudflareDeploy = process.env.IRSAL_DEPLOY_TARGET === 'cloudflare';

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === 'seatbelt';

// `npm run dev:offline` passes its keyless settings here and disables .env
// loading for that run; see scripts/dev-offline.mjs.
const offlineVars: Record<string, string> | undefined = process.env
  .IRSAL_DEV_OFFLINE_VARS
  ? JSON.parse(process.env.IRSAL_DEV_OFFLINE_VARS)
  : undefined;

const localBindingConfig = {
  main: 'worker.ts',
  compatibility_flags: ['nodejs_compat'],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: 'site-creator-r2',
        },
      ]
    : [],
  ...(offlineVars ? { vars: offlineVars } : {}),
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  return {
    environments: { client: { build: { sourcemap: false } } },
    css: { postcss: { plugins: [tailwindcss()] } },
    server: {
      watch: {
        ignored: [
          '**/work/**',
          '**/test-results/**',
          '**/playwright-report/**',
        ],
        ...(isCodexSeatbeltSandbox
          ? { useFsEvents: false, usePolling: true }
          : {}),
      },
    },
    plugins: [
      clientSecurity(),
      vinext(),
      sites(),
      cloudflare({
        ...(process.env.IRSAL_STATE_PATH && !isCloudflareDeploy
          ? { persistState: { path: process.env.IRSAL_STATE_PATH } }
          : {}),
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        ...(isCloudflareDeploy
          ? { configPath: 'wrangler.jsonc' }
          : { configPath: 'wrangler.local.jsonc', config: localBindingConfig }),
      }),
    ],
  };
});
