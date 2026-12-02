import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Forge manifest requests only scopes required by implemented Jira features', async () => {
  const manifest = await read('../manifest.yml');
  const scopeBlock = manifest.match(/permissions:\s*\n\s+scopes:([\s\S]*?)(?:\n\S|$)/)?.[1] ?? '';
  const scopes = [...scopeBlock.matchAll(/^\s+-\s+([^\s#]+)/gm)].map((match) => match[1]);
  assert.deepEqual(scopes, ['read:jira-work', 'read:jira-user', 'write:jira-work', 'read:app-user-token', 'storage:app']);
  assert.doesNotMatch(scopeBlock, /manage:jira|delete:/i);
});

test('Jira issue resolver uses the current user and requests a minimal field allowlist', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /api\.asUser\(\)\.requestJira/);
  assert.match(resolver, /fields=summary,status,issuetype,assignee/);
  assert.doesNotMatch(resolver, /api\.asApp\(\)\.requestJira/);
});

test('resolver maps failures to safe messages rather than exposing raw errors', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /getIssueLoadError\(response\?\.status\)/);
  assert.match(resolver, /Unable to contact Jira right now\. Please try again\./);
  assert.doesNotMatch(resolver, /error\.message|response\.text\(\)|JSON\.stringify\(error\)/);
});

test('Forge bridge mock is enabled only for an explicit test build', async () => {
  const build = await read('../scripts/build-ui.mjs');
  assert.match(build, /process\.env\.FORGE_BRIDGE_MOCK === 'true'/);
  assert.match(build, /test\/fixtures\/forge-bridge\.mjs/);
  assert.doesNotMatch(build, /FORGE_BRIDGE_MOCK\s*=\s*true/);
});

test('preview surfaces disclose sample data and clearly separate it from user-triggered Jira actions', async () => {
  const [dashboard, issuePanel] = await Promise.all([
    read('../static/dashboard/index.html'),
    read('../static/issue-panel/index.html')
  ]);
  assert.match(dashboard, /illustrative sample data, not live procurement findings/);
  assert.match(issuePanel, /Sample source documents only · Jira tasks are created only after an explicit user action/);
});

test('Rovo connector uses a customer-managed Cloudflare remote and user-scoped A2A auth', async () => {
  const manifest = await read('../manifest.yml');
  assert.match(manifest, /rovo:agentConnector:/);
  assert.match(manifest, /name: Seepsight Procurement/);
  assert.match(manifest, /version: '1\.0'/);
  assert.match(manifest, /jsonRpcTransport:\s*\n\s+endpoint: seepsight-a2a-endpoint/);
  assert.match(manifest, /key: seepsight-a2a-endpoint[\s\S]*?auth:\s*\n\s+appUserToken:\s*\n\s+enabled: true/);
  assert.match(manifest, /configurable:[\s\S]*?supportedPatterns:\s*\n\s+- "\*\.workers\.dev"/);
  assert.match(manifest, /storage:\s*\n\s+inScopeEUD: true/);
  assert.match(manifest, /external:\s*\n\s+configurable:\s*\n\s+enabled: true/);
});

test('Jira configuration page consumes a one-time code through Forge Remote', async () => {
  const [manifest, page, build] = await Promise.all([
    read('../manifest.yml'),
    read('../static/config/app.js'),
    read('../scripts/build-ui.mjs')
  ]);
  assert.match(manifest, /jira:adminPage:/);
  assert.match(manifest, /useAsConfig: true/);
  assert.match(manifest, /endpoint: seepsight-pair-endpoint/);
  assert.match(page, /permissions\.remote\.set/);
  assert.match(page, /seepsight-cloudflare/);
  assert.match(page, /workers\.dev/);
  assert.match(page, /invokeRemote/);
  assert.match(page, /\/api\/v1\/jira\/pair/);
  assert.match(page, /body: \{ code \}/);
  assert.match(page, /\/api\/v1\/jira\/unlink/);
  assert.match(page, /permissions\.remote\.set/);
  assert.match(build, /name: 'config', directory: 'static\/config'/);
});
