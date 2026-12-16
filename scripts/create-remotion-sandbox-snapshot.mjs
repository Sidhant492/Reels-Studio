import { Sandbox } from '@vercel/sandbox';

const root = '/tmp/reel-render';
const version = '4.0.548';
const image = 'vercel/sandbox/node:22';

async function runChecked(sandbox, cmd, args, cwd = root) {
  const result = await sandbox.runCommand({ cmd, args, cwd });
  if (result.exitCode !== 0) {
    throw new Error((await result.stderr()).slice(-1200) || `${cmd} failed.`);
  }
}

const sandbox = await Sandbox.create({
  image,
  architecture: 'arm64',
  region: 'iad1',
  timeout: 20 * 60 * 1000,
  persistent: false,
  networkPolicy: 'allow-all',
});

try {
  await runChecked(sandbox, 'mkdir', ['-p', root], '/tmp');
  await sandbox.writeFiles([{
    path: `${root}/package.json`,
    content: Buffer.from(JSON.stringify({ name: 'reelstudio-remotion-runner', private: true, type: 'module' })),
  }]);
  await runChecked(sandbox, 'npm', [
    'install', '--no-audit', '--no-fund', '--no-save',
    `@remotion/renderer@${version}`,
    `@remotion/cli@${version}`,
    `@remotion/effects@${version}`,
  ]);
  await runChecked(sandbox, 'npx', ['remotion', 'browser', 'ensure']);
  await sandbox.updateNetworkPolicy('deny-all');
  const snapshot = await sandbox.snapshot({ expiration: 30 * 24 * 60 * 60 * 1000 });
  console.log(`REMOTION_SANDBOX_SNAPSHOT_ID=${snapshot.snapshotId}`);
} finally {
  await sandbox.stop().catch(() => undefined);
}
