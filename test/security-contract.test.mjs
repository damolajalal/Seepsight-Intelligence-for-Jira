import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Forge manifest requests only scopes required by implemented Jira features', async () => {
  const manifest = await read('../manifest.yml');
  const scopeBlock = manifest.match(/permissions:\s*\n\s+scopes:([\s\S]*?)(?:\n\S|$)/)?.[1] ?? '';
  const scopes = [...scopeBlock.matchAll(/^\s+-\s+([^\s#]+)/gm)].map((match) => match[1]);
  assert.deepEqual(scopes, ['read:jira-work', 'read:jira-user', 'write:jira-work', 'storage:app', 'read:chat:rovo']);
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

test('company dashboard starts without sample figures and demo data remains explicitly separated', async () => {
  const [dashboard, issuePanel] = await Promise.all([
    read('../static/dashboard/index.html'),
    read('../static/issue-panel/index.html')
  ]);
  assert.match(dashboard, /Demo sample/);
  assert.match(dashboard, /Waiting for Jira project analysis/);
  assert.match(dashboard, /Supplier exposure will appear after a company dataset is analysed/);
  assert.doesNotMatch(dashboard, /Northstar Supplies|Greenfield Trading|Westline Partners|Illustrative exposure trend|sample findings/);
  assert.match(issuePanel, /Sample source documents only · Jira tasks are created only after an explicit user action/);
});

test('consolidated investigation includes every saved company finding and supports an isolated synthetic demo investigation', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /for \(let offset = 0; offset < total; offset \+= FINDING_PAGE_SIZE\)/);
  assert.match(resolver, /findings\.length !== total/);
  assert.match(resolver, /SEEPSIGHT CONSOLIDATED PROCUREMENT INVESTIGATION/);
  assert.match(resolver, /One Jira investigation covers every finding/);
  assert.match(resolver, /descriptionText\.length > 28000/);
  assert.doesNotMatch(resolver, /descriptionText\.slice\(0, 28000\)/);
  assert.match(resolver, /procurement-investigation:/);
  assert.match(resolver, /createDemoProcurementInvestigation/);
  assert.match(resolver, /getDemoInvestigationStorageKey/);
  assert.match(resolver, /loadDemoJiraInvestigation/);
  assert.match(resolver, /synthetic demo fixture/);
  assert.match(resolver, /getProcurementInvestigation/);
});

test('consolidated Jira investigation supports project-scoped assignee search and assignment', async () => {
  const [resolver, manifest, dashboard] = await Promise.all([
    read('../src/index.js'),
    read('../manifest.yml'),
    read('../static/dashboard/app.js')
  ]);
  assert.match(resolver, /export async function searchInvestigationAssignees/);
  assert.match(resolver, /user\/assignable\/search/);
  assert.match(resolver, /export async function assignProcurementInvestigation/);
  assert.match(resolver, /issue\/\$\{investigation\.issueKey\}\/assignee/);
  assert.match(resolver, /payload\?\.workspaceMode === 'demo'/);
  assert.match(manifest, /key: search-investigation-assignees/);
  assert.match(manifest, /key: assign-procurement-investigation/);
  assert.match(dashboard, /searchInvestigationAssignees/);
  assert.match(dashboard, /assignProcurementInvestigation/);
  assert.match(dashboard, /Assign investigation to/);
  assert.match(dashboard, /workspaceMode: isDemo \? 'demo' : 'live'/);
  assert.match(dashboard, /Create one investigation for all .* demo findings/);
  assert.match(dashboard, /getProcurementInvestigation/);
});

test('Rovo uses native Forge agent actions without an external connector', async () => {
  const [manifest, resolver] = await Promise.all([
    read('../manifest.yml'),
    read('../src/index.js')
  ]);
  assert.match(manifest, /rovo:agent:/);
  assert.match(manifest, /key: get-procurement-summary/);
  assert.match(manifest, /key: search-procurement-findings/);
  assert.match(manifest, /key: create-procurement-investigation/);
  assert.match(manifest, /key: get-procurement-investigation/);
  assert.match(resolver, /export async function getProcurementSummary/);
  assert.match(resolver, /export async function searchProcurementFindings/);
  assert.match(resolver, /export async function createProcurementInvestigation/);
  assert.match(resolver, /export async function getProcurementInvestigation/);
  assert.doesNotMatch(manifest, /rovo:agentConnector|seepsight-a2a-endpoint|seepsight-cloudflare|seepsight-rovo-api/);
  assert.doesNotMatch(manifest, /read:app-user-token/);
});

test('External Hub pairing page is no longer exposed by the Jira-native Forge manifest', async () => {
  const manifest = await read('../manifest.yml');
  assert.doesNotMatch(manifest, /jira:adminPage:/);
  assert.doesNotMatch(manifest, /seepsight-pair-endpoint/);
  assert.doesNotMatch(manifest, /baseUrl: https:\/\/seepsight-rovo-api/);
});

test('D1 schema enforces company, Jira identity and task isolation', async () => {
  const schema = await read('../cloudflare/schema.sql');
  assert.match(schema, /external_company_id TEXT NOT NULL UNIQUE/);
  assert.match(schema, /secret_hash TEXT NOT NULL UNIQUE/);
  assert.doesNotMatch(schema, /hub_secret TEXT|plaintext_secret TEXT|api_token TEXT/i);
  assert.match(schema, /code_hash TEXT PRIMARY KEY/);
  assert.match(schema, /expires_at TEXT NOT NULL/);
  assert.match(schema, /used_at TEXT/);
  assert.match(schema, /UNIQUE\(cloud_id, account_id, installation_id\)/);
  assert.match(schema, /PRIMARY KEY\(id, cloud_id, account_id, installation_id\)/);
  assert.match(schema, /UNIQUE\(tenant_id, analysis_id\)/);
  assert.match(schema, /idx_a2a_tasks_scope ON a2a_tasks\(cloud_id, account_id, installation_id/);
});

test('Worker scopes Jira reads and task lookups to the authenticated installation and user', async () => {
  const worker = await read('../cloudflare/src/index.ts');
  assert.match(worker, /WHERE cloud_id = \? AND account_id = \? AND installation_id = \?/);
  assert.match(worker, /l\.status = 'active'/);
  assert.match(worker, /WHERE t\.id = \? AND t\.cloud_id = \? AND t\.account_id = \? AND t\.installation_id = \?/);
  assert.match(worker, /JOIN tenants company ON company\.id = t\.tenant_id AND company\.status = 'active'/);
  assert.match(worker, /tenant_id = \?/);
  assert.match(worker, /context_id = \? AND tenant_id = \? AND cloud_id = \? AND account_id = \? AND installation_id = \?/);
  assert.match(worker, /jira\.account_unlinked/);
  assert.match(worker, /NOT EXISTS \(SELECT 1 FROM pairing_codes p WHERE p\.created_by_credential_id = hub_credentials\.id\)/);
  assert.match(worker, /DELETE FROM pairing_codes WHERE tenant_id = \? AND used_at IS NULL/);
  assert.match(worker, /expires_at > CURRENT_TIMESTAMP/);
  assert.match(worker, /sqliteTimestamp\(expiresAtDate\)/);
  const http = await read('../cloudflare/src/http.ts');
  assert.match(http, /replace\("T", " "\)/);
});

test('Forge FIT validation rejects conflicting signed installation and Jira API context claims', async () => {
  const auth = await read('../cloudflare/src/forge-auth.ts');
  assert.match(auth, /nestedInstallationId !== topLevelInstallationId/);
  assert.match(auth, /installationApiBaseUrl !== apiBaseUrl/);
  assert.match(auth, /contextCloudId !== installationCloudId/);
});

test('Jira connection status verifies the signed-in user through Jira before tenant lookup', async () => {
  const worker = await read('../cloudflare/src/index.ts');
  const start = worker.indexOf('async function jiraContext');
  const end = worker.indexOf('async function unlinkJiraAccount', start);
  const handler = worker.slice(start, end);
  assert.match(handler, /x-forge-oauth-user/);
  assert.match(handler, /resolveJiraUser\(userToken, identity\)/);
  assert.match(handler, /identity\.accountId !== accountId/);
  assert.match(handler, /identity\.cloudId, accountId, identity\.installationId/);
});

test('Worker JSON body parser requires an explicit JSON content type', async () => {
  const worker = await read('../cloudflare/src/index.ts');
  assert.match(worker, /contentType\.toLowerCase\(\)\.startsWith\("application\/json"\)/);
  assert.match(worker, /Content-Type must be application\/json/);
});

test('Rovo A2A validates JSON-RPC request IDs and the Jira user message envelope', async () => {
  const worker = await read('../cloudflare/src/index.ts');
  assert.match(worker, /payload\.id === undefined \|\| payload\.id === null/);
  assert.match(worker, /Number\.isFinite\(payload\.id\)/);
  assert.match(worker, /message\.role !== "ROLE_USER"/);
  assert.match(worker, /typeof message\.messageId !== "string"/);
  assert.match(worker, /A valid A2A user message is required/);
});

test('Hub credentials expire quickly without invalidating concurrent admin actions', async () => {
  const worker = await read('../cloudflare/src/index.ts');
  const schema = await read('../cloudflare/schema.sql');
  assert.match(worker, /Date\.now\(\) \+ 15 \* 60 \* 1000/);
  assert.ok((worker.match(/expires_at > CURRENT_TIMESTAMP/g) || []).length >= 5);
  assert.match(worker, /status = 'revoked' OR expires_at <= CURRENT_TIMESTAMP/);
  assert.match(schema, /expires_at TEXT NOT NULL/);
  assert.doesNotMatch(worker, /UPDATE hub_credentials SET status = 'revoked'.*role = 'admin'/);
});

test('Forge development deployment is independent of the postponed Hub and Cloudflare Worker', async () => {
  const [script, packageJson, workflow] = await Promise.all([
    read('../scripts/deploy-dev.mjs'),
    read('../package.json'),
    read('../.github/workflows/deploy-development.yml')
  ]);
  assert.match(script, /Cloudflare Hub deployment is intentionally skipped/);
  assert.doesNotMatch(script, /example\.workers\.dev|REPLACE_AFTER_CREATING_D1|readyz|AbortSignal\.timeout/);
  assert.match(script, /scripts\/build-ui\.mjs/);
  assert.match(script, /forge', 'lint'/);
  assert.match(script, /forge', 'deploy', '-e', 'development'/);
  assert.doesNotMatch(script, /forge', 'deploy', '-e', 'production'/);
  assert.match(workflow, /FORGE_EMAIL/);
  assert.match(workflow, /FORGE_API_TOKEN/);
  assert.match(workflow, /npm run deploy:dev/);
  assert.match(workflow, /forge install --upgrade --site one-atlas-ndvw\.atlassian\.net --product jira --environment development/);
  assert.match(workflow, /--non-interactive --confirm-scopes/);
  assert.doesNotMatch(workflow, /seepsight\.atlassian\.net/);
  assert.doesNotMatch(workflow, /CLOUDFLARE|BOOTSTRAP_TOKEN|HUB_INGESTION_PEPPER|wrangler|workers\.dev|D1 schema/i);
  assert.equal(JSON.parse(packageJson).scripts['deploy:dev'], 'node scripts/deploy-dev.mjs');
});


test('live company dashboard and Rovo never fall back to demo rows after an upload', async () => {
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(dashboard, /const isLiveWorkspace = activeWorkspaceMode === 'company'/);
  assert.match(dashboard, /const isLive = activeWorkspaceMode === 'company'/);
  assert.match(dashboard, /const isDemo = activeWorkspaceMode === 'demo'/);
  assert.match(dashboard, /const rows = isLive \? \(localRows \|\| \[\]\) : \(isDemo && viewName === 'investigations' \? \[\] : \(demoRows\[viewName\] \|\| \[\]\)\)/);
  assert.match(dashboard, /COMPANY WORKSPACE · No company dataset has been uploaded yet/);
  assert.match(dashboard, /if \(isOverview\) renderExecutiveOverview\(\)/);
  assert.match(dashboard, /LIVE COMPANY ANALYSIS/);
  assert.match(dashboard, /DEMO WORKSPACE/);
});

test('evidence chunk resolver enforces bounded payload size and variable chunk metadata', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /JSON\.stringify\(records\)\.length \* 2 > 200 \* 1024/);
  assert.match(resolver, /evidenceChunkSizes: Array\.isArray\(finding\?\.evidenceChunkSizes\)/);
  assert.match(resolver, /getEvidenceChunkWindow\(chunkSizes, offset, limit\)/);
});

test('manual Jira investigation creation uses only a saved company finding and is idempotent', async () => {
  const resolver = await read('../src/index.js');
  const start = resolver.indexOf("resolver.define('createFindingIssue'");
  const end = resolver.indexOf('const DEMO_PROCUREMENT', start);
  const create = resolver.slice(start, end);
  assert.match(create, /getAnalysisKeyForRequest\(context, payload\)/);
  assert.match(create, /readFindingById\(analysisKey, saved, findingId\)/);
  assert.doesNotMatch(create, /const finding = payload\?\.finding/);
  assert.match(create, /procurement-investigation:/);
  assert.match(create, /already exists for/);
});

test('analysis storage commits the active metadata pointer only after all finding and evidence chunks', async () => {
  const resolver = await read('../src/index.js');
  const start = resolver.indexOf("resolver.define('saveProcurementAnalysis'");
  const end = resolver.indexOf("resolver.define('createFindingIssue'", start);
  const save = resolver.slice(start, end);
  const pointer = save.indexOf('await kvs.set(key, metadata)');
  assert.ok(pointer > 0);
  assert.ok(save.indexOf('await Promise.all', save.indexOf('const evidenceWrites')) < pointer);
  assert.match(save.slice(pointer), /const firstPage = chunks\.flat\(\)\.slice\(0, FINDING_PAGE_SIZE\)/);
  assert.doesNotMatch(save.slice(pointer), /readFindingPage\(/);
});


test('Rovo button attempts the installed native Forge agent instead of a false-negative availability preflight', async () => {
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(dashboard, /rovo\.open\(\{ type: 'forge', agentName: 'Seepsight Procurement'/);
  assert.doesNotMatch(dashboard, /rovo\.isEnabled\(\)/);
});

test('synthetic demo summary, Rovo search fixture and dashboard expose six documented findings', async () => {
  const [resolver, dashboard] = await Promise.all([
    read('../src/index.js'),
    read('../static/dashboard/app.js')
  ]);
  const fixture = resolver.slice(resolver.indexOf('const DEMO_PROCUREMENT'), resolver.indexOf('async function getRovoProjectContext'));
  const ids = [...fixture.matchAll(/id: 'FND-\d+'/g)].map((match) => match[0]);
  assert.equal(ids.length, 6);
  assert.match(fixture, /totalIssues: 6/);
  assert.match(resolver, /priorityFindings: DEMO_PROCUREMENT\.findings, totalFindings: 6/);
  assert.match(resolver, /procurement-investigation:demo:v2:/);
  assert.match(resolver, /The synthetic demo fixture documents /);
  const dashboardFindings = dashboard.slice(dashboard.indexOf('  findings: ['), dashboard.indexOf('  suppliers: ['));
  assert.equal([...dashboardFindings.matchAll(/\['FND-\d+'/g)].length, 6);
});
