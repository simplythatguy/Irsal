import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import { defineConfig } from 'vite';

// Serves Studio components in isolation for browser specs; never part of the app build.
const root = fileURLToPath(new URL('../../..', import.meta.url));
export default defineConfig({
  root,
  // The app and this harness may run together; their dependency optimizers must not share files.
  cacheDir: 'node_modules/.vite-harness',
  configFile: false,
  plugins: [react()],
  css: { postcss: { plugins: [tailwindcss()] } },
  resolve: { alias: { '@': root } },
  server: { port: Number(process.env.HARNESS_PORT ?? 3113), strictPort: true },
});
