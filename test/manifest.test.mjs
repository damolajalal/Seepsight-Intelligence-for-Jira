import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parse } from 'yaml';

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));

test('Forge manifest declares the expected Seepsight app and Rovo connector', () => {
  assert.equal(manifest.app.id, 'ari:cloud:ecosystem::app/ab006578-58fa-4518-a6b9-67986c22a98a');
  const [agent] = manifest.modules['rovo:agentConnector'];
  assert.equal(agent.key, 'seepsight-procurement-agent');
  assert.equal(agent.name, 'Seepsight Procurement');
  assert.ok(agent.name.length <= 30);
  assert.deepEqual(agent.productContexts, ['jira']);
  assert.equal(agent.protocols.agent2Agent.version, '1.0');
  assert.equal(agent.protocols.agent2Agent.jsonRpcTransport.endpoint, 'seepsight-a2a-endpoint');
  assert.equal(agent.protocols.agent2Agent.jsonRpcTransport.streaming, false);
});

test('Forge manifest declares a single project page and its resolver function', () => {
  const pages = manifest.modules['jira:projectPage'];
  assert.equal(pages.length, 1);
  assert.equal(pages[0].key, 'seepsight-project-page');
  assert.equal(pages[0].resolver.function, 'resolver');
  const functions = manifest.modules.function;
  assert.ok(functions.some((item) => item.key === 'resolver' && item.handler === 'index.handler'));
});

test('Forge remote endpoints and user authentication are wired correctly', () => {
  const endpoints = new Map(manifest.modules.endpoint.map((endpoint) => [endpoint.key, endpoint]));
  const a2a = endpoints.get('seepsight-a2a-endpoint');
  assert.ok(a2a);
  assert.equal(a2a.remote, 'seepsight-cloudflare');
  assert.equal(a2a.route.path, '/a2a/json-rpc');
  assert.equal(a2a.auth.appUserToken.enabled, true);

  const pairing = endpoints.get('seepsight-pair-endpoint');
  assert.ok(pairing);
  assert.equal(pairing.remote, 'seepsight-cloudflare');
  assert.equal(pairing.auth.appUserToken.enabled, true);

  const [config] = manifest.modules['jira:adminPage'];
  assert.equal(config.useAsConfig, true);
  assert.equal(config.resolver.endpoint, 'seepsight-pair-endpoint');
  assert.equal(config.resource, 'config');
});

test('Forge scopes and remote operations cover the integration', () => {
  const scopes = new Set(manifest.permissions.scopes);
  for (const scope of ['read:jira-work', 'read:jira-user', 'read:app-user-token']) {
    assert.ok(scopes.has(scope), `missing required scope: ${scope}`);
  }
  const [remote] = manifest.remotes;
  assert.equal(remote.key, 'seepsight-cloudflare');
  assert.ok(remote.operations.includes('compute'));
  assert.ok(remote.operations.includes('storage'));
});

test('all declared Custom UI resources have build output paths', () => {
  for (const resource of manifest.resources) {
    assert.ok(resource.path.startsWith('static/'));
  }
  const config = manifest.resources.find((resource) => resource.key === 'config');
  assert.equal(config.path, 'static/config/build');
  assert.ok(existsSync(new URL('../static/config/index.html', import.meta.url)));
  assert.ok(existsSync(new URL('../static/config/app.js', import.meta.url)));
});
