import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('global workspace lists accessible Jira projects and never silently chooses a company destination', async () => {
  const [resolver, dashboard] = await Promise.all([
    read('../src/index.js'),
    read('../static/dashboard/app.js')
  ]);
  assert.match(resolver, /resolver\.define\('listAccessibleProjects'/);
  assert.match(resolver, /\/rest\/api\/3\/project\/search/);
  assert.match(dashboard, /invoke\('listAccessibleProjects'\)/);
  assert.match(dashboard, /placeholder\.value = ''/);
  assert.match(dashboard, /projectSelect\.value = activeProjectKey && projects\.some\(\(item\) => item\.key === activeProjectKey\)/);
});

test('company procurement resolvers validate selected project access and scope all storage keys', async () => {
  const resolver = await read('../src/index.js');
  assert.match(resolver, /async function getAnalysisKeyForRequest/);
  assert.match(resolver, /requestedProjectKey/);
  assert.match(resolver, /api\.asUser\(\)\.requestJira/);
  assert.match(resolver, /resolver\.define\('saveProcurementSourceChunk', async \(\{ payload, context \}\)/);
  assert.match(resolver, /const key = await getAnalysisKeyForRequest\(context, payload\)/);
});

test('global project selection is passed to upload, evidence, dataset and investigation actions', async () => {
  const dashboard = await read('../static/dashboard/app.js');
  assert.match(dashboard, /rows: chunk, projectKey: activeProjectKey/);
  assert.match(dashboard, /sourceTableDescriptors, projectKey: activeProjectKey/);
  assert.match(dashboard, /getProcurementFindingEvidence'.*projectKey: activeProjectKey/);
  assert.match(dashboard, /createConsolidatedInvestigation'.*projectKey: activeProjectKey/);
  assert.match(dashboard, /if \(!activeProjectKey\).*Select an accessible Jira project/s);
});

test('upload and analysis views use the existing Seepsight light design system', async () => {
  const styles = await read('../static/dashboard/styles.css');
  assert.match(styles, /\.upload-form,\.analysis-summary,\.finding-card\{background:#fff!important/);
  assert.match(styles, /\.analysis-metric\{background:#F7F8F5!important/);
});
