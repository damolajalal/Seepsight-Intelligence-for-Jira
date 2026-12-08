import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const windows = process.platform === 'win32';
const run = (args) => spawnSync('npx', args, {
  cwd: root,
  stdio: 'inherit',
  shell: windows,
});

console.log('Deploying Seepsight Intelligence to the Jira development environment.');
console.log('Cloudflare Hub deployment is intentionally skipped.');

const build = run(['--no-install', 'node', 'scripts/build-ui.mjs']);
if (build.status !== 0) process.exit(build.status ?? 1);

const lint = run(['forge', 'lint']);
if (lint.status !== 0) process.exit(lint.status ?? 1);

const deploy = run(['forge', 'deploy', '-e', 'development']);
process.exit(deploy.status ?? 1);
