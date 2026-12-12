import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseProcurementRecords, parseCsv, parseJsonRecords } from '../static/dashboard/procurement-analysis.mjs';

test('CSV parser handles quoted commas, escaped quotes and newlines', () => {
  const rows = parseCsv('supplier,po,notes\n"Northstar, Ltd",PO-1,"said ""deliver""\nlate"');
  assert.equal(rows[0].supplier, 'Northstar, Ltd');
  assert.equal(rows[0].notes, 'said "deliver"\nlate');
});

test('JSON parser accepts arrays and records/data envelopes only', () => {
  assert.equal(parseJsonRecords('[{"po":"1"}]').length, 1);
  assert.equal(parseJsonRecords('{"records":[{"po":"1"}]}').length, 1);
  assert.throws(() => parseJsonRecords('{"unexpected":[]}'), /array of records/);
});

test('analysis flags short delivery and calculates potential exposure transparently', () => {
  const result = analyseProcurementRecords([
    { supplier: 'Northstar', po_number: 'PO-1', quantity_ordered: 100, quantity_received: 80, unit_price: 250, currency: 'NGN' }
  ], 'orders.csv');
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].category, 'Short delivery');
  assert.equal(result.findings[0].evidence.potentialExposure, 5000);
  assert.equal(result.summary.potentialExposure, 5000);
  assert.match(result.disclaimer, /not confirmed losses/);
});

test('analysis flags invoice price above reference and reports missing detector fields', () => {
  const result = analyseProcurementRecords([
    { supplier: 'Vendor A', po_number: 'PO-2', unit_price: 100, invoice_unit_price: 120 }
  ]);
  assert.equal(result.findings[0].category, 'Price variance');
  assert.ok(result.warnings.some((warning) => warning.includes('ordered and received')));
});

test('supplier risk is aggregated without inventing findings for clean rows', () => {
  const result = analyseProcurementRecords([
    { supplier: 'Vendor A', po_number: '1', quantity_ordered: 10, quantity_received: 10 },
    { supplier: 'Vendor A', po_number: '2', quantity_ordered: 10, quantity_received: 8 }
  ]);
  assert.equal(result.findings.length, 1);
  assert.equal(result.suppliers[0].risk, 'Medium');
});

import { getEvidenceChunkWindow } from '../src/evidence-pagination.mjs';

test('evidence pagination follows variable-sized chunks without skipping records', () => {
  const sizes = [3, 2, 4];
  assert.deepEqual(getEvidenceChunkWindow(sizes, 0, 4), { firstChunk: 0, lastChunk: 1, skip: 0 });
  assert.deepEqual(getEvidenceChunkWindow(sizes, 3, 4), { firstChunk: 1, lastChunk: 2, skip: 0 });
  assert.deepEqual(getEvidenceChunkWindow(sizes, 5, 3), { firstChunk: 2, lastChunk: 2, skip: 0 });
  assert.equal(getEvidenceChunkWindow(sizes, 9, 5), null);
});

test('evidence pagination starts at the correct offset inside a storage chunk', () => {
  assert.deepEqual(getEvidenceChunkWindow([4, 3, 2], 2, 4), { firstChunk: 0, lastChunk: 1, skip: 2 });
});
