/// <reference types="vite/client" />

declare namespace Cloudflare {
  interface Env {
    FILES: R2Bucket;
    GENERATION_QUEUE: Queue<{ id: string }>;
  }
}
