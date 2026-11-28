import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Vinext checks multipart POSTs against this limit before API dispatch.
  // Leave room for the envelope; /api/assets enforces the 10 MB image limit.
  experimental: { serverActions: { bodySizeLimit: '11mb' } },
};

export default nextConfig;
