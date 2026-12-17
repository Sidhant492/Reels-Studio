import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@remotion/bundler', '@remotion/renderer', '@remotion/effects', '@vercel/sandbox'],
  outputFileTracingIncludes: {
    '/api/inngest': [
      './node_modules/@remotion/studio/**/*',
      './node_modules/@remotion/effects/**/*',
      './node_modules/esbuild/node_modules/@esbuild/linux-x64/**/*',
      './src/remotion/**/*',
    ],
  },
};

export default nextConfig;
