import test from 'node:test';
import assert from 'node:assert/strict';
import { filterProcurementFindings } from '../src/procurement-search.mjs';

const findings = Array.from({ length: 240 }, (_, index) => ({
  id: 'F-' + index,
  title: index % 3 === 0 ? 'Invoice price variance' : 'Delivery review',
  severity: index % 2 === 0 ? 'High' : 'Medium',
  supplier: index % 5 === 0 ? 'Northstar' : 'Other'
}));

test('Rovo search filters the complete finding set before applying pagination', () => {
  const result = filterProcurementFindings(findings, { query: 'Northstar', severity: 'high', offset: 10, limit: 20 });
  const expected = findings.filter((item) => item.supplier === 'Northstar' && item.severity === 'High');
  assert.equal(result.total, expected.length);
  assert.deepEqual(result.findings, expected.slice(10, 30));
  assert.equal(result.nextOffset, 30);
  assert.equal(result.hasMore, expected.length > 30);
});

test('Rovo search is case-insensitive and returns stable page boundaries', () => {
  const first = filterProcurementFindings(findings, { query: 'INVOICE', limit: 25 });
  const second = filterProcurementFindings(findings, { query: 'invoice', offset: 25, limit: 25 });
  assert.equal(first.total, 80);
  assert.equal(first.findings.length, 25);
  assert.equal(second.findings.length, 25);
  assert.equal(new Set([...first.findings, ...second.findings].map((item) => item.id)).size, 50);
});

test('Rovo search safely bounds pagination input', () => {
  const result = filterProcurementFindings(findings, { offset: -5, limit: 1000 });
  assert.equal(result.offset, 0);
  assert.equal(result.findings.length, 100);
  assert.equal(result.hasMore, true);
});
