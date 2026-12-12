import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parse } from 'yaml';

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));

test('Forge manifest declares the native Seepsight Rovo agent and its Jira actions', () => {
  assert.equal(manifest.app.id, 'ari:cloud:ecosystem::app/ab006578-58fa-4518-a6b9-67986c22a98a');
  const [agent] = manifest.modules['rovo:agent'];
  assert.equal(agent.key, 'seepsight-procurement-agent');
  assert.equal(agent.name, 'Seepsight Procurement');
  assert.ok(agent.name.length <= 30);
  assert.ok(agent.prompt.includes('Never invent findings'));
  assert.deepEqual(agent.actions, ['get-procurement-summary', 'search-procurement-findings', 'create-procurement-investigation', 'get-procurement-investigation', 'search-investigation-assignees', 'assign-procurement-investigation']);
  const actions = new Map(manifest.modules.action.map((action) => [action.key, action]));
  assert.equal(actions.get('get-procurement-summary').function, 'getProcurementSummary');
  assert.equal(actions.get('search-procurement-findings').function, 'searchProcFindings');
  assert.equal(actions.get('create-procurement-investigation').actionVerb, 'CREATE');
  assert.equal(actions.get('search-investigation-assignees').function, 'searchInvAssignees');
  assert.equal(actions.get('assign-procurement-investigation').function, 'assignProcInvestigation');
  const functions = new Map(manifest.modules.function.map((item) => [item.key, item.handler]));
  assert.equal(functions.get('getProcurementSummary'), 'index.getProcurementSummary');
  assert.equal(functions.get('searchProcFindings'), 'index.searchProcurementFindings');
  assert.equal(functions.get('createProcInvestigation'), 'index.createProcurementInvestigation');
  assert.equal(functions.get('searchInvAssignees'), 'index.searchInvestigationAssignees');
  assert.equal(functions.get('assignProcInvestigation'), 'index.assignProcurementInvestigation');
});

test('Forge manifest exposes Seepsight in Apps and retains its project page', () => {
  const globalPages = manifest.modules['jira:globalPage'];
  assert.equal(globalPages.length, 1);
  assert.equal(globalPages[0].key, 'seepsight-global-page');
  assert.equal(globalPages[0].resource, 'dashboard');
  assert.equal(globalPages[0].resolver.function, 'resolver');
  assert.equal(globalPages[0].title, 'Seepsight Intelligence');
  const pages = manifest.modules['jira:projectPage'];
  const pages = manifest.modules['jira:projectPage'];
  assert.equal(pages.length, 1);
  assert.equal(pages[0].key, 'seepsight-project-page');
  assert.equal(pages[0].resolver.function, 'resolver');
  const functions = manifest.modules.function;
  assert.ok(functions.some((item) => item.key === 'resolver' && item.handler === 'index.handler'));
});

test('Jira-native manifest has no external Hub, Cloudflare or A2A dependency', () => {
  assert.equal(manifest.modules.endpoint, undefined);
  assert.equal(manifest.remotes, undefined);
  assert.equal(manifest.modules['jira:adminPage'], undefined);
  assert.ok(!manifest.permissions.scopes.includes('read:app-user-token'));
  assert.ok(manifest.permissions.scopes.includes('storage:app'));
});

test('all declared Custom UI resources have build output paths', () => {
  for (const resource of manifest.resources) {
    assert.ok(resource.path.startsWith('static/'));
    assert.ok(existsSync(new URL('../' + resource.path.replace('/build', '/index.html'), import.meta.url)));
  }
});
