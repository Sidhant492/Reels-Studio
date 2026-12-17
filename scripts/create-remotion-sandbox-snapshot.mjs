import { Sandbox } from '@vercel/sandbox';

const root = '/tmp/reel-render';
const version = '4.0.548';
const image = 'vercel/sandbox/node:22';
const baseSnapshotId = process.env.REMOTION_SANDBOX_BASE_SNAPSHOT_ID?.trim();
const arm64BrowserPackageAlternatives = [
  ['libnss3'],
  ['libnspr4'],
  ['libexpat1'],
  ['libdbus-1-3t64', 'libdbus-1-3'],
  ['libgbm1'],
  ['libasound2t64', 'libasound2'],
  ['libatk1.0-0t64', 'libatk1.0-0'],
  ['libatk-bridge2.0-0t64', 'libatk-bridge2.0-0'],
  ['libcups2t64', 'libcups2'],
  ['libdrm2'],
  ['libxkbcommon0'],
  ['libx11-6'],
  ['libxcomposite1'],
  ['libxdamage1'],
  ['libxext6'],
  ['libxfixes3'],
  ['libxrandr2'],
  ['libpango-1.0-0'],
  ['libcairo2'],
  ['fonts-liberation'],
];

async function runChecked(sandbox, cmd, args, cwd = root) {
  const result = await sandbox.runCommand({ cmd, args, cwd });
  if (result.exitCode !== 0) {
    const output = [await result.stderr(), await result.stdout()].filter(Boolean).join('\n');
    throw new Error(cmd + ' exited with ' + result.exitCode + ': ' + (output.slice(-2400) || 'no command output'));
  }
}

async function resolveAptPackage(sandbox, alternatives) {
  for (const packageName of alternatives) {
    const result = await sandbox.runCommand({
      cmd: 'apt-cache',
      args: ['policy', packageName],
      cwd: '/tmp',
    });
    const output = await result.stdout();
    if (result.exitCode === 0 && /^\s*Candidate:\s+(?!\(none\))/m.test(output)) {
      return packageName;
    }
  }

  throw new Error('No installable package candidate found for ' + alternatives.join(' or ') + '.');
}

const sandbox = await Sandbox.create({
  ...(baseSnapshotId
    ? { source: { type: 'snapshot', snapshotId: baseSnapshotId } }
    : { image, architecture: 'arm64' }),
  region: 'iad1',
  timeout: 20 * 60 * 1000,
  persistent: false,
  networkPolicy: 'allow-all',
});

try {
  console.log(baseSnapshotId ? 'Using existing Remotion browser snapshot.' : 'Creating a clean ARM64 Remotion sandbox.');
  await runChecked(sandbox, 'sudo', [
    '-n', 'env', 'DEBIAN_FRONTEND=noninteractive', 'TERM=dumb', 'apt-get', 'update',
  ], '/tmp');
  const browserPackages = await Promise.all(
    arm64BrowserPackageAlternatives.map((alternatives) => resolveAptPackage(sandbox, alternatives)),
  );
  console.log('Installing Chromium system libraries.');
  await runChecked(sandbox, 'sudo', [
    '-n',
    'env',
    'DEBIAN_FRONTEND=noninteractive',
    'DEBCONF_NONINTERACTIVE_SEEN=true',
    'TERM=dumb',
    'apt-get',
    'install',
    '--yes',
    '--no-install-recommends',
    ...browserPackages,
  ], '/tmp');

  await runChecked(sandbox, 'mkdir', ['-p', root], '/tmp');
  if (!baseSnapshotId) {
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
  }

  console.log('Checking Chromium shared libraries and startup.');
  const browserSmokeTest = `set -eu
browser="$(find node_modules/.remotion -type f -path '*/linux-arm64/chrome-headless-shell-linux-arm64/headless_shell' -print -quit)"
if [ -z "$browser" ]; then
  echo "Remotion ARM64 Chrome Headless Shell was not found." >&2
  exit 1
fi
unresolved="$(ldd "$browser" | grep 'not found' || true)"
if [ -n "$unresolved" ]; then
  printf 'Chrome has unresolved system libraries:\\n%s\\n' "$unresolved" >&2
  exit 1
fi
version="$("$browser" --version)"
printf 'Chromium executable: %s\\n' "$version"
set +e
timeout 10s "$browser" --headless=old --no-sandbox --disable-setuid-sandbox --disable-gpu --disable-dev-shm-usage --no-zygote --single-process --remote-debugging-port=0 --user-data-dir=/tmp/reelstudio-chrome-smoke about:blank >/tmp/reelstudio-chrome-smoke.log 2>&1
status=$?
set -e
cat /tmp/reelstudio-chrome-smoke.log
if grep -q 'DevTools listening on' /tmp/reelstudio-chrome-smoke.log; then
  echo "Remotion Chromium startup smoke test passed."
  exit 0
fi
echo "Chromium did not expose its DevTools endpoint (exit $status)." >&2
exit 1
`;
  await runChecked(sandbox, 'bash', ['-c', browserSmokeTest]);

  await sandbox.updateNetworkPolicy('deny-all');
  const snapshot = await sandbox.snapshot({ expiration: 30 * 24 * 60 * 60 * 1000 });
  console.log(`REMOTION_SANDBOX_SNAPSHOT_ID=${snapshot.snapshotId}`);
} finally {
  await sandbox.stop().catch(() => undefined);
}
