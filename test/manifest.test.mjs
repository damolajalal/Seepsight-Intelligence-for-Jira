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
  assert.deepEqual(agent.actions, ['get-procurement-summary', 'search-procurement-findings', 'create-procurement-investigation']);
  const actions = new Map(manifest.modules.action.map((action) => [action.key, action]));
  assert.equal(actions.get('get-procurement-summary').function, 'getProcurementSummary');
  assert.equal(actions.get('search-procurement-findings').function, 'searchProcFindings');
  assert.equal(actions.get('create-procurement-investigation').actionVerb, 'CREATE');
  assert.match(actions.get('create-procurement-investigation').inputs.workspace.description, /demo findings are synthetic/i);
  const functions = new Map(manifest.modules.function.map((item) => [item.key, item.handler]));
  assert.equal(functions.get('getProcurementSummary'), 'index.getProcurementSummary');
  assert.equal(functions.get('searchProcFindings'), 'index.searchProcurementFindings');
  assert.equal(functions.get('createProcInvestigation'), 'index.createProcurementInvestigation');
});


test('Rovo can explicitly select synthetic demo data without mixing it with company data', () => {
  const [agent] = manifest.modules['rovo:agent'];
  assert.match(agent.prompt, /workspace: demo/);
  assert.match(agent.prompt, /never presented as company findings/i);
  const actions = new Map(manifest.modules.action.map((action) => [action.key, action]));
  for (const key of ['get-procurement-summary', 'search-procurement-findings']) {
    const workspace = actions.get(key).inputs.workspace;
    assert.equal(workspace.required, false);
    assert.match(workspace.description, /demo.*synthetic.*otherwise use company/i);
  }
});

test('Forge manifest declares a single project page and its resolver function', () => {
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


test('Forge manifest exposes Seepsight in Jira Apps and retains its project page', () => {
  const globalPages = manifest.modules['jira:globalPage'];
  assert.equal(globalPages.length, 1);
  assert.equal(globalPages[0].key, 'seepsight-global-page');
  assert.equal(globalPages[0].resource, 'dashboard');
  assert.equal(globalPages[0].resolver.function, 'resolver');
  assert.equal(globalPages[0].title, 'Seepsight Intelligence');
  const projectPages = manifest.modules['jira:projectPage'];
  assert.equal(projectPages.length, 1);
  assert.equal(projectPages[0].key, 'seepsight-project-page');
  assert.ok(manifest.modules.function.some((item) => item.key === 'resolver' && item.handler === 'index.handler'));
});

test('Forge manifest exposes safe read-only procurement tools through native Rovo MCP', () => {
  const [mcp] = manifest.modules['rovo:mcp'];
  assert.equal(mcp.key, 'seepsight-procurement-mcp');
  assert.equal(mcp.name, 'Seepsight Procurement MCP');
  assert.deepEqual(mcp.tools, ['get-procurement-summary', 'search-procurement-findings']);
  assert.ok(!mcp.tools.includes('create-procurement-investigation'));
  assert.equal(manifest.app.rovo.tag, 'seep');
  assert.ok(manifest.app.rovo.description.length <= 100);
  assert.ok(manifest.app.rovo.keywords.join('').length <= 50);
});
