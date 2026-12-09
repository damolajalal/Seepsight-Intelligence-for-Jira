import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseProcurementDatasets, classifyProcurementDataset } from '../static/dashboard/multi-dataset-analysis.mjs';

test('classifies procurement datasets from filenames and headers', () => {
  assert.equal(classifyProcurementDataset('purchase_orders.csv', [{ 'PO Number': 'PO-1', Supplier: 'A' }]), 'orders');
  assert.equal(classifyProcurementDataset('supplier_invoices.csv', [{ 'Invoice Number': 'I-1', 'Invoice Amount': 50 }]), 'invoices');
});

test('correlates separate order, invoice and receipt files without flattening them', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme', 'Ordered Qty': 10, 'Unit Price': 100 }] },
    { name: 'invoices.csv', dataset: 'invoices', records: [{ 'Invoice Number': 'INV-1', 'PO Number': 'PO-1', Supplier: 'Acme', 'Invoice Qty': 12 }] },
    { name: 'receipts.csv', dataset: 'receipts', records: [{ 'PO Number': 'PO-1', 'Accepted Qty': 9 }] }
  ]);
  assert.equal(result.datasetCount, 3);
  assert.equal(result.rowCount, 3);
  assert.equal(result.findings.some((f) => f.category === 'Invoice quantity exceeds accepted receipts'), true);
  const finding = result.findings.find((f) => f.category === 'Invoice quantity exceeds accepted receipts');
  assert.equal(finding.evidence.difference, 3);
  assert.equal(finding.sourceFile, 'invoices.csv');
});

test('detects repeated invoice records only when their context matches', () => {
  const result = analyseProcurementDatasets([{ name: 'invoices.csv', dataset: 'invoices', records: [
    { 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Invoice Amount': 100, Currency: 'NGN' },
    { 'Invoice Number': ' inv-1 ', Supplier: ' ACME ', 'Invoice Amount': 100, Currency: 'NGN' },
    { 'Invoice Number': 'INV-1', Supplier: 'Other', 'Invoice Amount': 100, Currency: 'NGN' }
  ] }]);
  assert.equal(result.findings.filter((f) => f.category === 'Duplicate invoice').length, 1);
});

test('detects unmatched payments and avoids inventing links when invoice IDs are missing', () => {
  const result = analyseProcurementDatasets([
    { name: 'invoices.csv', dataset: 'invoices', records: [{ 'Invoice Number': 'INV-1' }] },
    { name: 'payments.csv', dataset: 'payments', records: [{ 'Payment Reference': 'PAY-1', 'Invoice Number': 'INV-2', Amount: 50 }, { 'Payment Reference': 'PAY-2', Amount: 20 }] }
  ]);
  assert.equal(result.findings.filter((f) => f.category === 'Payment without matching invoice').length, 1);
});

test('reports missing datasets and preserves source dataset metadata', () => {
  const result = analyseProcurementDatasets([{ name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme' }] }]);
  assert.equal(result.datasets[0].type, 'orders');
  assert.ok(result.warnings.some((warning) => warning.includes('Supplier master is missing')));
});

test('uses promised dates and receipt evidence for late and short delivery indicators', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-LATE', Supplier: 'Acme', 'Ordered Qty': 10, 'Promised Date': '2026-01-01' }] },
    { name: 'receipts.csv', dataset: 'receipts', records: [{ 'PO Number': 'PO-LATE', 'Accepted Qty': 7, 'Received Date': '2026-01-10' }] }
  ]);
  assert.ok(result.findings.some((f) => f.category === 'Late delivery'));
  assert.ok(result.findings.some((f) => f.category === 'Short delivery' && f.evidence.shortfall === 3));
});

test('reports slow approvals only when both request and completion timestamps exist', () => {
  const result = analyseProcurementDatasets([
    { name: 'approvals.csv', dataset: 'approvals', records: [
      { 'PO Number': 'PO-1', 'Requested At': '2026-01-01', 'Completed At': '2026-01-10' },
      { 'PO Number': 'PO-2', 'Requested At': '2026-01-01' }
    ] }
  ]);
  assert.equal(result.findings.filter((f) => f.category === 'Slow approvals').length, 1);
  assert.equal(result.findings.find((f) => f.category === 'Slow approvals').evidence.elapsedDays, 9);
});

test('detects invoice price variance and payment overage using matching supplier and currency', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme', 'Unit Price': 100 }] },
    { name: 'invoices.csv', dataset: 'invoices', records: [{ 'Invoice Number': 'INV-1', 'PO Number': 'PO-1', Supplier: 'Acme', 'Invoice Unit Price': 120, 'Invoice Qty': 2, 'Invoice Amount': 240, Currency: 'NGN' }] },
    { name: 'payments.csv', dataset: 'payments', records: [{ 'Payment Reference': 'PAY-1', 'Invoice Number': 'INV-1', Supplier: 'Acme', Amount: 300, Currency: 'NGN' }] }
  ]);
  assert.ok(result.findings.some((f) => f.category === 'Invoice price above PO price' && f.evidence.potentialExposure === 40));
  assert.ok(result.findings.some((f) => f.category === 'Invoice payment overage' && f.evidence.overpayment === 60));
  assert.equal(result.summary.potentialExposure, 60);
  assert.equal(result.suppliers[0].potentialExposure, 60);
});

test('does not reconcile payments when supplier or currency context is not comparable', () => {
  const result = analyseProcurementDatasets([
    { name: 'invoices.csv', dataset: 'invoices', records: [{ 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Invoice Amount': 100, Currency: 'NGN' }] },
    { name: 'payments.csv', dataset: 'payments', records: [{ 'Invoice Number': 'INV-1', Amount: 150 }] }
  ]);
  assert.equal(result.findings.some((f) => f.category === 'Invoice payment overage'), false);
});

test('skips payment overage when the invoice identifier is duplicated and ambiguous', () => {
  const result = analyseProcurementDatasets([
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Invoice Amount': 100, Currency: 'NGN' },
      { 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Invoice Amount': 100, Currency: 'NGN' }
    ] },
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Invoice Number': 'INV-1', Supplier: 'Acme', Amount: 250, Currency: 'NGN' }
    ] }
  ]);
  assert.equal(result.findings.some((f) => f.category === 'Invoice payment overage'), false);
});

test('runs inventory, supplier-return, rejected receipt and requisition, and approved-budget controls', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', Supplier: 'Acme', 'PO Date': '2026-03-01', 'Ordered Qty': 10, 'PO Unit Price': 100, Currency: 'NGN', 'Requisition ID': 'REQ-1', Department: 'Operations' },
      { 'PO Number': 'PO-2', Supplier: 'Acme', 'PO Date': '2026-03-02', 'Ordered Qty': 10, 'PO Unit Price': 100, Currency: 'NGN', 'Requisition ID': 'REQ-1', Department: 'Operations' }
    ] },
    { name: 'inventory.csv', dataset: 'inventory', records: [{ 'Product ID': 'ITEM-1', 'Stock on Hand': 4, 'Reorder Level': 10, 'As Of Date': '2026-03-01' }] },
    { name: 'returns.csv', dataset: 'returns', records: [
      { 'Supplier ID': 'SUP-1', 'Return ID': 'RET-1', Supplier: 'Acme' },
      { 'Supplier ID': 'SUP-1', 'Return ID': 'RET-2', Supplier: 'Acme' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [{ 'PO Number': 'PO-1', 'Quality Status': 'Rejected', 'Rejected Qty': 2 }] },
    { name: 'requisitions.csv', dataset: 'requisitions', records: [{ 'Requisition ID': 'REQ-1', 'Requisition Status': 'Rejected' }] },
    { name: 'budgets.csv', dataset: 'budgets', records: [{ 'Budget ID': 'BUD-1', 'Budget Amount': 1000, 'Period Start': '2026-01-01', 'Period End': '2026-12-31', 'Budget Status': 'Approved', Currency: 'NGN', Department: 'Operations' }] }
  ]);
  const categories = new Set(result.findings.map((finding) => finding.category));
  for (const category of [
    'Inventory at or below reorder level',
    'Repeated supplier returns',
    'Rejected or poor-quality receipt',
    'Purchase against rejected requisition',
    'Purchase commitments exceed approved budget'
  ]) assert.ok(categories.has(category), `missing ${category}`);
  assert.equal(result.findings.find((f) => f.category === 'Purchase commitments exceed approved budget').evidence.overrunAmount, 1000);
});
