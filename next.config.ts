import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@remotion/bundler', '@remotion/renderer', '@vercel/sandbox'],
  outputFileTracingIncludes: {
    '/api/inngest': ['./node_modules/@remotion/studio/**/*'],
  },
};

export default nextConfig;
