import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@remotion/bundler', '@remotion/renderer', '@vercel/sandbox'],
  outputFileTracingIncludes: {
    '/api/inngest': [
      './node_modules/@remotion/studio/**/*',
      './node_modules/esbuild/node_modules/@esbuild/linux-x64/**/*',
      './src/remotion/**/*',
    ],
  },
};

export default nextConfig;
