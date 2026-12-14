import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('company source upload defines the same safe chunk limit enforced by the client', async () => {
  const resolver = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(resolver, /const SOURCE_TABLE_CHUNK_LIMIT = 120000;/);
  assert.match(resolver, /JSON\.stringify\(rows\)\.length > SOURCE_TABLE_CHUNK_LIMIT/);
  assert.match(dashboard, /batchSize \+ rowSize > 120000/);
});

test('company analysis restores time, supplier, commodity and delivery-delay charts', async () => {
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(dashboard, /Purchase value by month/);
  assert.match(dashboard, /Top suppliers by purchase value/);
  assert.match(dashboard, /Top commodities by purchase value/);
  assert.match(dashboard, /Commodity spend by month/);
  assert.match(dashboard, /commodityMonthly/);
  assert.match(dashboard, /Late deliveries by purchase month/);
  assert.ok(dashboard.includes('analysis.procurementCharts = buildProcurementCharts(analysis.canonicalTables)'));
  assert.match(dashboard, /renderProcurementCharts\(secondaryView, analysis\.procurementCharts\)/);
});
