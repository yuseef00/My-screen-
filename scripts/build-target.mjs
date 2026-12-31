import { spawnSync } from 'node:child_process';

const target = process.argv[2];
if (target !== 'android' && target !== 'webos' && target !== 'web') {
  console.error('Usage: node scripts/build-target.mjs <android|webos|web>');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    BUILD_TARGET: target,
    VITE_BUILD_TARGET: target,
  },
});

process.exit(result.status ?? 1);
