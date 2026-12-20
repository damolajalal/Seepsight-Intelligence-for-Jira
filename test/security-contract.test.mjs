import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Forge manifest requests only scopes required by implemented Jira features', async () => {
  const manifest = await read('../manifest.yml');
  const scopeBlock = manifest.match(/permissions:\s*\n\s+scopes:([\s\S]*?)(?:\n\S|$)/)?.[1] ?? '';
  const scopes = [...scopeBlock.matchAll(/^\s+-\s+([^\s#]+)/gm)].map((match) => match[1]);
  assert.deepEqual(scopes, ['read:jira-work', 'read:jira-user', 'write:jira-work', 'storage:app', 'read:graph:user:atlassian', 'read:graph:team:atlassian']);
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
  assert.match(dashboard, /Preview figures remain clearly labelled as examples/);
  assert.match(issuePanel, /Sample source documents only · Jira tasks are created only after an explicit user action/);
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
  assert.match(resolver, /export async function getProcurementSummary/);
  assert.match(resolver, /export async function searchProcurementFindings/);
  assert.match(resolver, /export async function createProcurementInvestigation/);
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
  assert.match(script, /forge', 'deploy', '-e', 'development'/);
  assert.match(script, /MAJOR_VERSION_RULE/);
  assert.match(script, /forge', 'deploy', '-e', 'development'/);
  assert.doesNotMatch(script, /forge', 'deploy', '-e', 'production'/);
  assert.match(workflow, /FORGE_EMAIL/);
  assert.match(workflow, /FORGE_API_TOKEN/);
  assert.match(workflow, /npm run deploy:dev/);
  assert.match(workflow, /forge install --upgrade --site one-atlas-ndvw\.atlassian\.net --product Jira --environment development/);
  assert.doesNotMatch(workflow, /CLOUDFLARE|BOOTSTRAP_TOKEN|HUB_INGESTION_PEPPER|wrangler|workers\.dev|D1 schema/i);
  assert.equal(JSON.parse(packageJson).scripts['deploy:dev'], 'node scripts/deploy-dev.mjs');
});

test('Rovo keeps synthetic Demo retrieval separate from Company evidence and supports labelled Demo investigations', async () => {
  const resolver = await read('../src/index.js');
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(resolver, /workspace: isDemo \? 'demo' : 'company'/);
  assert.match(resolver, /const isDemo = String\(payload\?\.workspace \|\| ''\)\.toLowerCase\(\) === 'demo'/);
  assert.match(resolver, /getSyntheticDemoAnalysis\(\)/);
  assert.match(resolver, /DEMO — SYNTHETIC SAMPLE DATA — NOT COMPANY EVIDENCE/);
  assert.match(resolver, /isDemo \? 'demo:' : 'company:'/);
  assert.match(dashboard, /Send all Demo findings as one Jira investigation/);
  assert.match(dashboard, /synthetic-demo-v1/);
});

test('Company findings create one idempotent Jira investigation containing the full saved analysis', async () => {
  const resolver = await read('../src/index.js');
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(resolver, /resolver\.define\('createConsolidatedInvestigation'/);
  assert.match(resolver, /payload\?\.analysisId/);
  assert.match(resolver, /for \(let offset = 0; offset < totalFindings; offset \+= FINDING_PAGE_SIZE\)/);
  assert.match(resolver, /procurement-investigation:/);
  assert.match(resolver, /All \$\{totalFindings\} .*findings were consolidated/);
  assert.match(resolver, /Individual finding issues are disabled/);
  assert.match(dashboard, /Send all findings as one Jira investigation/);
  assert.match(dashboard, /Send all Demo findings as one Jira investigation/);
  assert.match(dashboard, /synthetic-demo-v1/);
  assert.match(dashboard, /Send consolidated investigation to Jira/);
  assert.doesNotMatch(dashboard, /invoke\('createFindingIssue'/);
});


test('Teamwork Graph resolver executes the persisted query as the current user only', async () => {
  const [resolver, manifest] = await Promise.all([read('../src/index.js'), read('../manifest.yml')]);
  assert.match(resolver, /api\.asUser\(\)\.requestTeamworkGraph/);
  assert.match(resolver, /customQuery\(queryKey: \$queryKey, queryParams: \$queryParams, first: 25\)/);
  assert.match(resolver, /queryParams: \{ me: userAri \}/);
  assert.match(resolver, /ari:cloud:identity::user\/\$\{currentUser\.accountId\}/);
  assert.match(resolver, /TEAMWORK_GRAPH_QUERY_KEY/);
  assert.match(resolver, /resolver\.define\('getTeamworkGraphTeams'/);
  assert.match(manifest, /key: resolver/);
  assert.doesNotMatch(resolver, /api\.asApp\(\)\.requestTeamworkGraph/);
  assert.doesNotMatch(resolver, /cypherQuery\s*\(/);
});


test('Jira project discovery paginates beyond the first 100 projects', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /while \(!isLast && pages < 100\)/);
  assert.match(resolver, /startAt=\$\{startAt\}&maxResults=100/);
  assert.match(resolver, /startAt \+= values\.length/);
  assert.match(resolver, /projects\.set\(project\.key/);
});

test('Global Seepsight keeps project selection optional and exposes the project picker', async () => {
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(dashboard, /invoke\('listAccessibleProjects'\)/);
  assert.match(dashboard, /projectSelect\.hidden = false/);
  assert.match(dashboard, /No project selected · Demo remains available/);
  assert.match(dashboard, /Demo workspace remains available without selecting a Jira project/);
});

test('Financial amounts are rendered without currency selectors or labels', async () => {
  const dashboard = await read('../static/dashboard/app.js');
  assert.doesNotMatch(dashboard, /Financial currency|currency-filter|selectedCompanyCurrency|hasSelectedCurrencyTransactions/);
  assert.match(dashboard, /const moneyValue = \(value\) => value == null \? 'Not available' : Number\(value\)\.toLocaleString\(\)/);
  assert.match(dashboard, /Number\(supplier\.potentialExposure \|\| 0\)\.toLocaleString\(\)/);
});

test('Teamwork Graph permission failures are explained and can be retried from the page', async () => {
  const [dashboard, resolver] = await Promise.all([read('../static/dashboard/app.js'), read('../src/index.js')]);
  assert.match(dashboard, /refresh\.addEventListener\('click', load\)/);
  assert.match(dashboard, /invoke\('getTeamworkGraphTeams'\)/);
  assert.match(resolver, /response\?\.status === 401 \|\| response\?\.status === 403/);
  assert.match(resolver, /Teamwork Graph access is not authorised/);
  assert.match(resolver, /Atlassian rejected the Teamwork Graph query/);
});


test('Explicit project selection overrides the Jira page context for saved analysis lookups', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /const projectKey = context\?\.projectKey \?\? context\?\.extension\?\.project\?\.key/);
  assert.match(resolver, /const projectKey = requestedProjectKey \|\| contextualProjectKey/);
  assert.match(resolver, /requestedProjectKey && requestedProjectKey !== contextualProjectKey/);
  assert.match(resolver, /getAnalysisKey\(\{ \.\.\.context, projectKey \}\)/);
});


test('All visible Demo surfaces display amounts without currency symbols or currency codes', async () => {
  const [dashboardHtml, dashboardApp, demoFixture, issuePanelHtml] = await Promise.all([
    read('../static/dashboard/index.html'),
    read('../static/dashboard/app.js'),
    read('../static/dashboard/demo-procurement-fixture.mjs'),
    read('../static/issue-panel/index.html')
  ]);
  for (const surface of [dashboardHtml, dashboardApp, demoFixture, issuePanelHtml]) {
    assert.doesNotMatch(surface, /₦|NGN/);
  }
  assert.match(dashboardApp, /200 × 24,000 = 4,800,000/);
  assert.match(dashboardHtml, /48\.2M/);
});
