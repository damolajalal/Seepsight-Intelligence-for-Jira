import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('company source upload defines the same safe chunk limit enforced by the client', async () => {
  const resolver = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(resolver, /const SOURCE_TABLE_CHUNK_LIMIT = 120000;/);
  assert.match(resolver, /JSON\.stringify\(rows\)\.length > SOURCE_TABLE_CHUNK_LIMIT/);
  assert.match(dashboard, /batchSize \+ rowSize > 36000/);
  assert.match(dashboard, /for \(let attempt = 1; attempt <= 3; attempt\+\+\)/);
});

test('demo and company analysis share time, supplier, commodity and delivery-delay charts', async () => {
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(dashboard, /Purchase value by month/);
  assert.match(dashboard, /Top suppliers by purchase value/);
  assert.match(dashboard, /Top commodities by purchase value/);
  assert.match(dashboard, /Commodity spend by month/);
  assert.match(dashboard, /Supplier spend by month/);
  assert.match(dashboard, /supplierMonthly/);
  assert.match(dashboard, /demoAnalysis\.procurementCharts = buildProcurementCharts/);
  assert.match(dashboard, /renderProcurementCharts\(secondaryView, analysis\.procurementCharts\)/);
  assert.match(dashboard, /commodityMonthly/);
  assert.match(dashboard, /Late deliveries by purchase month/);
  assert.ok(dashboard.includes('analysis.procurementCharts = buildProcurementCharts(analysis.canonicalTables)'));
  assert.match(dashboard, /renderProcurementCharts\(secondaryView, analysis\.procurementCharts\)/);
});

test('financial metrics and charts display raw amounts as plain numbers', async () => {
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(dashboard, /const money = \(value\) => Number\(value\)\.toLocaleString/);
  assert.match(dashboard, /const moneyValue = \(value\) => value == null \? 'Not available' : Number\(value\)\.toLocaleString\(\)/);
  assert.match(dashboard, /renderProcurementCharts\(secondaryView, analysis\.procurementCharts\)/);
  assert.doesNotMatch(dashboard, /Financial currency|currency-filter|currencyFilter|selectedCompanyCurrency/);
});

test('uses appropriate chart types and one consolidated Jira investigation action', async () => {
  const dashboard = await readFile(new URL('../static/dashboard/app.js', import.meta.url), 'utf8');
  assert.match(dashboard, /const addLineTrend =/);
  assert.match(dashboard, /const addColumns =/);
  assert.match(dashboard, /const addDonut =/);
  assert.match(dashboard, /const addCorrelation =/);
  assert.match(dashboard, /Purchase value by month/);
  assert.match(dashboard, /Supplier spend vs delivery delay/);
  assert.match(dashboard, /Send consolidated investigation to Jira/);
  assert.match(dashboard, /invoke\('createConsolidatedInvestigation'/);
  assert.doesNotMatch(dashboard, /invoke\('createFindingIssue'/);
  assert.match(dashboard, /Dataset coverage/);
  assert.doesNotMatch(dashboard, /Persisted source datasets/);
});
