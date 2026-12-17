import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('dashboard exposes labelled navigation and current-page state', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /<nav class="nav" id="main-navigation" aria-label="Main navigation">/);
  assert.match(html, /data-view="overview" aria-current="page"/);
  for (const view of ['investigations', 'findings', 'suppliers', 'actions', 'teamgraph']) {
    assert.match(html, new RegExp(`data-view="${view}"`));
  }
});

test('dashboard refresh control has an explicit accessible name', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /id="refresh" type="button" aria-label="Refresh Jira project context"/);
});

test('related-record navigation keeps the dialog open for a continuous review flow', async () => {
  const app = await read('../static/dashboard/app.js');
  assert.match(app, /if \(!dialog\.open\) dialog\.showModal\(\)/);
  assert.match(app, /setView\(nextView\);\s*dialogFallbackFocus = document\.querySelector\(`\.nav-item\[data-view="\$\{nextView\}"\]`\);\s*openRecordDetails\(nextView, record\);/);
  assert.doesNotMatch(app, /record-dialog'\)\.close\(\);\s*setView\(nextView\)/);
});

test('dashboard record dialog has an accessible name and close control', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /<dialog id="record-dialog"[^>]*aria-labelledby="record-dialog-title"/);
  assert.match(html, /id="record-dialog-title"/);
  assert.match(html, /id="record-dialog-close" type="button" aria-label="Close details"/);
});

test('dashboard and issue panel explicitly identify preview-only content', async () => {
  const [dashboard, issuePanel] = await Promise.all([
    read('../static/dashboard/index.html'),
    read('../static/issue-panel/index.html')
  ]);
  assert.match(dashboard, /Jira-native workspace/);
  assert.match(dashboard, /Preview figures remain clearly labelled as examples/);
  assert.match(issuePanel, /SAMPLE ONLY/);
  assert.match(issuePanel, /Forge app workspace · Checklist progress persists per Jira issue · Sample source documents only/);
});

test('issue panel exposes accessible evidence progress and review status', async () => {
  const html = await read('../static/issue-panel/index.html');
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-valuemin="0"/);
  assert.match(html, /aria-valuemax="3"/);
  assert.match(html, /id="review-message" role="status" aria-live="polite"/);
  assert.match(html, /id="review-button" type="button" aria-pressed="false"/);
});

test('interactive apps avoid injecting record content through innerHTML', async () => {
  const [dashboard, issuePanel] = await Promise.all([
    read('../static/dashboard/app.js'),
    read('../static/issue-panel/app.js')
  ]);
  assert.doesNotMatch(dashboard, /\.innerHTML\s*=/);
  assert.doesNotMatch(issuePanel, /\.innerHTML\s*=/);
});

test('issue panel supports comfortable touch targets and reduced-motion preferences', async () => {
  const css = await read('../static/issue-panel/styles.css');
  assert.match(css, /\.evidence-check input\{width:18px;height:18px\}/);
  assert.match(css, /#review-button\{min-height:40px/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:reduce\)/);
});

test('dashboard provides keyboard skip navigation and a main landmark target', async () => {
  const html = await read('../static/dashboard/index.html');
  const css = await read('../static/dashboard/styles.css');
  assert.match(html, /<a class="skip-link" href="#main-content">Skip to main content<\/a>/);
  assert.match(html, /<main class="main" id="main-content" tabindex="-1">/);
  assert.match(css, /\.skip-link:focus\{transform:translateY\(0\)/);
});

test('dashboard navigation glyphs are hidden from assistive technology', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.equal((html.match(/<span aria-hidden="true">/g) || []).length, 8);
});

test('dashboard record dialog describes its content and focuses a clear close control', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /aria-describedby="record-dialog-summary"/);
  assert.match(html, /id="record-dialog-close" type="button" aria-label="Close details" autofocus/);
});

test('related-record navigation restores focus to the current section after closing', async () => {
  const app = await read('../static/dashboard/app.js');
  assert.match(app, /let dialogFallbackFocus = null/);
  assert.match(app, /const focusTarget = dialogOpener\?\.isConnected \? dialogOpener : dialogFallbackFocus/);
  assert.match(app, /dialogFallbackFocus = document\.querySelector\(\`.nav-item\[data-view=/);
  assert.match(app, /else titleNode\.focus\(\)/);
});

test('record dialog title is a programmatic focus target', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /id="record-dialog-title" tabindex="-1"/);
});


test('dashboard refresh reports failures and prevents overlapping requests', async () => {
  const app = await read('../static/dashboard/app.js');
  assert.match(app, /const refreshed = await loadContext\(\)/);
  assert.match(app, /Could not refresh Jira context/);
  assert.match(app, /refreshButton\.disabled = true/);
  assert.match(app, /refreshButton\.setAttribute\('aria-busy', 'true'\)/);
  assert.match(app, /refreshButton\.disabled = false/);
  assert.match(app, /refreshButton\.removeAttribute\('aria-busy'\)/);
  assert.match(app, /return true;[\s\S]*catch(?:\s*\([^)]*\))?\s*\{[\s\S]*return false;/);
});

test('dashboard connection state is announced to assistive technology', async () => {
  const html = await read('../static/dashboard/index.html');
  assert.match(html, /id="connection-label" role="status" aria-live="polite"/);
});

test('dashboard and issue panel define narrow-screen layouts', async () => {
  const [dashboard, issuePanel] = await Promise.all([
    read('../static/dashboard/styles.css'),
    read('../static/issue-panel/styles.css')
  ]);
  assert.match(dashboard, /@media\(max-width:620px\)/);
  assert.match(dashboard, /\.shell\{display:block\}/);
  assert.match(dashboard, /\.nav\{display:flex;overflow-x:auto/);
  assert.match(issuePanel, /@media\(max-width:430px\)/);
  assert.match(issuePanel, /\.review-controls\{align-items:flex-start;flex-direction:column/);
});


test('issue panel presents a quantified sample variance with a verification caveat', async () => {
  const html = await read('../static/issue-panel/index.html');
  assert.match(html, /1,000 ordered − 800 received = 200 units to investigate/);
  assert.match(html, /₦4,800,000/);
  assert.match(html, /not a confirmed loss/);
  assert.match(html, /verify signed source documents/);
});


test('evidence review is persisted through tenant-scoped Forge storage', async () => {
  const [source, manifest, pkg] = await Promise.all([
    read('../src/index.js'), read('../manifest.yml'), read('../package.json')
  ]);
  assert.match(source, /import \{ kvs \} from '@forge\/kvs'/);
  assert.match(source, /resolver\.define\('getEvidenceReview'/);
  assert.match(source, /resolver\.define\('saveEvidenceReview'/);
  assert.match(source, /evidence-review:\$\{cloudId\}:\$\{issueKey\}/);
  assert.match(manifest, /- storage:app/);
  assert.equal(JSON.parse(pkg).dependencies['@forge/kvs'], 'latest');
});


test('Jira follow-up creation is explicitly scoped and user-triggered', async () => {
  const [source, manifest] = await Promise.all([read('../src/index.js'), read('../manifest.yml')]);
  assert.ok(source.includes("resolver.define('createFollowUpTask'"));
  assert.match(source, /method: 'POST'/);
  assert.ok(source.includes("issuetype: { id: String(taskType.id) }"));
  assert.match(source, /issuetype\/project\?projectId=/);
  assert.match(source, /standard Task issue type available/);
  assert.ok(source.includes('api.asUser()'));
  assert.match(manifest, /- write:jira-work/);
});


test('mobile navigation has an explicit, keyboard-operable toggle and controlled menu', async () => {
  const [html, app, css] = await Promise.all([
    read('../static/dashboard/index.html'), read('../static/dashboard/app.js'), read('../static/dashboard/styles.css')
  ]);
  assert.match(html, /id="menu-toggle" type="button" aria-expanded="false" aria-controls="main-navigation"/);
  assert.match(html, /<nav class="nav" id="main-navigation" aria-label="Main navigation">/);
  assert.match(app, /menuToggle\.addEventListener\('click'/);
  assert.match(app, /event\.key === 'Escape'/);
  assert.match(app, /closeMobileNavigation\(\);/);
  assert.match(css, /\.sidebar\.mobile-nav-open \.nav\{display:grid/);
});

test('dashboard supports Jira-native CSV, Excel and JSON uploads without a remote Hub dependency', async () => {
  const [app, html, source, pkg] = await Promise.all([
    read('../static/dashboard/app.js'), read('../static/dashboard/index.html'),
    read('../src/index.js'), read('../package.json')
  ]);
  assert.doesNotMatch(app, /requestRemote/);
  assert.match(app, /parseCsv/);
  assert.match(app, /parseJsonRecords/);
  assert.match(app, /parseXlsx\(await file\.arrayBuffer\(\)\)/);
  assert.match(html, /data-view="analysis"/);
  assert.match(app, /input\.accept = '\.csv,\.xlsx,\.json,/);
  assert.match(source, /resolver\.define\('saveProcurementAnalysis'/);
  assert.match(source, /resolver\.define\('getProcurementAnalysis'/);
  assert.match(source, /resolver\.define\('createFindingIssue'/);
  assert.equal(JSON.parse(pkg).dependencies.fflate, '0.8.4');
});


test('company uploads activate a separate workspace without demo-record fallback', async () => {
  const [app, html] = await Promise.all([
    read('../static/dashboard/app.js'),
    read('../static/dashboard/index.html')
  ]);
  assert.match(html, /id="workspace-switch"/);
  assert.match(html, /<option value="demo">Demo<\/option>/);
  assert.match(html, /<option value="company" disabled>Company<\/option>/);
  assert.match(app, /let activeWorkspace = 'demo'/);
  assert.match(app, /activeWorkspace = currentAnalysis \? 'company' : 'demo'/);
  assert.match(app, /const rows = activeWorkspace === 'company' \? \(localRows \|\| \[\]\)/);
  assert.match(app, /Demo records are kept separate and are not used as fallback data/);
  assert.match(app, /function renderCompanyOverview\(\)/);
  assert.match(app, /Orders reviewed/);
  assert.match(app, /Purchase orders with findings/);
  assert.match(app, /Orders without finding/);
  assert.match(app, /Order totals count distinct purchase-order IDs/);
});

test('company source tables upload in bounded chunks before analysis activation', async () => {
  const app = await read('../static/dashboard/app.js');
  const resolver = await read('../src/index.js');
  assert.match(app, /invoke\('saveProcurementSourceChunk'/);
  assert.match(app, /batchSize \+ rowSize > 36000/);
  assert.match(app, /sourceTableDescriptors\[dataset\]\.push\(\{ index: chunkIndex, start: rowStart, count: chunk\.length \}\)/);
  assert.match(app, /invoke\('saveProcurementAnalysis',\{analysis: analysisSummary, sourceUploadId, sourceTableDescriptors, projectKey: activeProjectKey\}\)/);
  assert.match(resolver, /resolver\.define\('saveProcurementSourceChunk'/);
  assert.match(resolver, /sourceVersion,\s*sourceTables: sourceTableDescriptors/);
  assert.match(resolver, /resolver\.define\('getProcurementDatasetPage'/);
});

test('Rovo assistant is explicitly scoped to the selected workspace and separates Demo chat from Company evidence', async () => {
  const [app, manifest] = await Promise.all([read('../static/dashboard/app.js'), read('../manifest.yml')]);
  assert.match(app, /const selectedWorkspace = activeWorkspace === 'company' \? 'company' : 'demo'/);
  assert.match(app, /pass workspace: company/);
  assert.match(app, /pass workspace: demo/);
  assert.match(app, /Do not reuse Demo findings, suppliers, amounts, dates, records or claims as Company evidence/);
  assert.match(manifest, /workspace explicitly supplied in the Rovo launch prompt/);
  assert.match(manifest, /Demo findings, suppliers, amounts, dates, records and chat claims are not Company facts/);
});


test('Teamwork Graph page executes only the registered read-only query for the current user', async () => {
  const [manifest, app, source, html, fixture] = await Promise.all([
    read('../manifest.yml'), read('../static/dashboard/app.js'), read('../src/index.js'),
    read('../static/dashboard/index.html'), read('./fixtures/forge-bridge.mjs')
  ]);
  assert.match(manifest, /read:graph:user:atlassian/);
  assert.match(manifest, /read:graph:team:atlassian/);
  assert.match(source, /8a9a7c4e-6946-4228-9fbc-9672afdbc881/);
  assert.match(source, /customQuery\\(queryKey: \\$queryKey, queryParams: \\$queryParams, first: 25\\)/);
  assert.match(source, /queryParams: \\{ me: userAri \\}/);
  assert.match(source, /ari:cloud:identity::user\\/\\$\\{currentUser\\.accountId\\}/);
  assert.match(source, /api\.asUser\(\)\.requestTeamworkGraph/);
  assert.match(source, /CypherQueryResultListNode/);
  assert.match(source, /AtlassianTeam/);
  assert.match(app, /invoke\('getTeamworkGraphTeams'\)/);
  assert.match(html, /data-view="teamgraph"/);
  assert.match(fixture, /resolverName === 'getTeamworkGraphTeams'/);
  assert.doesNotMatch(source, /cypherQuery\s*\(/);
});
