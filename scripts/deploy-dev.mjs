import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = readFileSync(resolve(root, 'manifest.yml'), 'utf8');
const wrangler = readFileSync(resolve(root, 'cloudflare/wrangler.toml'), 'utf8');

const remoteMatch = manifest.match(/^\s+baseUrl:\s*(https:\/\/[^\s]+)\s*$/m);
if (!remoteMatch) {
  console.error('Deployment blocked: the fixed Seepsight Cloudflare remote URL is missing.');
  process.exit(1);
}

let remoteUrl;
try {
  remoteUrl = new URL(remoteMatch[1]);
} catch {
  console.error('Deployment blocked: the Seepsight Cloudflare remote URL is invalid.');
  process.exit(1);
}

if (
  remoteUrl.protocol !== 'https:' ||
  !remoteUrl.hostname.endsWith('.workers.dev') ||
  remoteUrl.hostname.includes('example.workers.dev') ||
  remoteUrl.pathname !== '/' ||
  remoteUrl.search ||
  remoteUrl.hash
) {
  console.error('Deployment blocked: replace the example URL with the exact HTTPS workers.dev URL printed by Wrangler.');
  process.exit(1);
}

if (/database_id\s*=\s*["']REPLACE_AFTER_CREATING_D1["']/.test(wrangler)) {
  console.error('Deployment blocked: create the Cloudflare D1 database on the Free plan and set its database_id first.');
  process.exit(1);
}

try {
  const healthResponse = await fetch(new URL('/readyz', remoteUrl), {
    signal: AbortSignal.timeout(5000),
  });
  const health = healthResponse.ok ? await healthResponse.json() : null;
  if (!healthResponse.ok || health?.status !== 'ready' || health?.service !== 'seepsight-rovo-api') {
    throw new Error('Health check returned an unexpected response.');
  }
} catch {
  console.error('Deployment blocked: the configured Seepsight Cloudflare Worker did not pass /readyz.');
  process.exit(1);
}

const windows = process.platform === 'win32';
const run = (args) => spawnSync('npx', args, {
  cwd: root,
  stdio: 'inherit',
  shell: windows,
});

const lint = run(['forge', 'lint']);
if (lint.status !== 0) process.exit(lint.status ?? 1);

const deploy = run(['forge', 'deploy', '-e', 'development']);
process.exit(deploy.status ?? 1);
