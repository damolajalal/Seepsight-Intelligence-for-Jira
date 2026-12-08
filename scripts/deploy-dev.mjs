import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const run = (command, args) => spawnSync(command, args, {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

console.log('Deploying Seepsight Intelligence to the Jira development environment.');
console.log('Cloudflare Hub deployment is intentionally skipped.');

const build = run(process.execPath, [resolve(root, 'scripts/build-ui.mjs')]);
if (build.status !== 0) process.exit(build.status ?? 1);

const lint = run('npx', ['forge', 'lint']);
if (lint.status !== 0) process.exit(lint.status ?? 1);

const deploy = run('npx', ['forge', 'deploy', '-e', 'development']);
process.exit(deploy.status ?? 1);
