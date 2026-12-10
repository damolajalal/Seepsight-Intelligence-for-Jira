import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const run = (command, args) => {
  if (process.platform === 'win32' && command === 'npx') {
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npx ${args.join(' ')}`], {
      cwd: root,
      stdio: 'inherit',
    });
  }

  return spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
  });
};

console.log('Deploying Seepsight Intelligence to the Jira development environment.');
console.log('Cloudflare Hub deployment is intentionally skipped.');

const build = run(process.execPath, [resolve(root, 'scripts/build-ui.mjs')]);
if (build.status !== 0) process.exit(build.status ?? 1);

const lint = run('npx', ['forge', 'lint']);
if (lint.status !== 0) process.exit(lint.status ?? 1);

// Forge deploy runs lint internally; approvals are passed to that deployment check.
// This guarded main-branch workflow deploys only to the Jira development environment.
// Trigger the guarded workflow after its Forge install command is corrected. // Deploy the 100,000-row combined procurement upload limit.

const deploy = run('npx', [
  'forge', 'deploy', '-e', 'development', '--non-interactive',
  '--approve', 'MAJOR_VERSION_RULE', 'SYSTEM_USER_CHANGE_RULE',
]);
process.exit(deploy.status ?? 1);
