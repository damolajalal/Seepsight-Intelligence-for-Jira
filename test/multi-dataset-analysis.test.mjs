import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseProcurementDatasets, classifyProcurementDataset } from '../static/dashboard/multi-dataset-analysis.mjs';
import { demoProcurementFiles } from '../static/dashboard/demo-procurement-fixture.mjs';

test('consolidates repeated late-delivery exceptions into one category with every affected source row', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', Supplier: 'Acme', 'Promised Date': '2026-01-01' },
      { 'PO Number': 'PO-2', Supplier: 'Acme', 'Promised Date': '2026-01-02' },
      { 'PO Number': 'PO-3', Supplier: 'Beta', 'Promised Date': '2026-01-03' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-1', 'Received Date': '2026-01-05' },
      { 'PO Number': 'PO-2', 'Received Date': '2026-01-08' },
      { 'PO Number': 'PO-3', 'Received Date': '2026-01-10' }
    ] }
  ]);
  const delayed = result.findings.filter((finding) => finding.category === 'Late delivery');
  assert.equal(delayed.length, 1);
  assert.equal(delayed[0].affectedRecords, 3);
  assert.equal(delayed[0].evidenceRecords.length, 3);
  assert.deepEqual(delayed[0].evidenceRecords.map((record) => record.sourceRow), [2, 3, 4]);
  assert.deepEqual(delayed[0].supplierNames, ['Acme', 'Beta']);
  assert.equal(result.summary.affectedRecords, 3);
});

test('detects and consolidates late payments with invoice due-date and payment-date evidence', () => {
  const result = analyseProcurementDatasets([
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Due Date': '2026-01-05', 'Invoice Amount': 100, Currency: 'NGN' },
      { 'Invoice Number': 'INV-2', Supplier: 'Beta', 'Due Date': '2026-01-10', 'Invoice Amount': 200, Currency: 'NGN' }
    ] },
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Payment Reference': 'PAY-1', 'Invoice Number': 'INV-1', Supplier: 'Acme', 'Payment Date': '2026-01-08', Amount: 100, Currency: 'NGN' },
      { 'Payment Reference': 'PAY-2', 'Invoice Number': 'INV-2', Supplier: 'Beta', 'Payment Date': '2026-01-15', Amount: 200, Currency: 'NGN' }
    ] }
  ]);
  const late = result.findings.find((finding) => finding.category === 'Late payment');
  assert.ok(late);
  assert.equal(late.affectedRecords, 2);
  assert.deepEqual(late.evidenceRecords.map((record) => record.evidence.daysLate), [3, 5]);
});

test('assigns high risk to strong payment and approval control breaches', () => {
  const result = analyseProcurementDatasets([
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Payment Reference': 'PAY-UNMATCHED', 'Invoice Number': 'INV-MISSING', Amount: 500, Currency: 'NGN' }
    ] }
  ]);
  const finding = result.findings.find((item) => item.category === 'Payment without matching invoice');
  assert.ok(finding);
  assert.equal(finding.severity, 'High');
  assert.equal(result.summary.highRisk, 1);
});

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

test('detects supplier delivery deterioration only with six months of dated receipt evidence', () => {
  const orderRows = [], receiptRows = [];
  const months = [
    ['2026-01-05','2026-01-06'],['2026-02-05','2026-02-06'],['2026-03-05','2026-03-06'],
    ['2026-04-05','2026-04-10'],['2026-05-05','2026-05-10'],['2026-06-05','2026-06-10']
  ];
  months.forEach(([poDate, receivedDate], index) => {
    const po = 'PO-' + (index + 1);
    orderRows.push({ 'PO Number': po, Supplier: 'Acme', 'PO Date': poDate, 'Promised Date': poDate });
    receiptRows.push({ 'PO Number': po, 'Received Date': receivedDate, 'Received Qty': 10 });
  });
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: orderRows },
    { name: 'receipts.csv', dataset: 'receipts', records: receiptRows }
  ]);
  const trend = result.findings.find((finding) => finding.category === 'Supplier performance decline');
  assert.ok(trend);
  assert.equal(trend.evidence.deteriorationDays, 4);
});

test('does not flag contract price variance when a dated contract has no comparable purchase-order date', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme', 'Contract ID': 'C-1', 'PO Unit Price': 150 }] },
    { name: 'contracts.csv', dataset: 'contracts', records: [{ 'Contract ID': 'C-1', Supplier: 'Acme', 'Contract Unit Price': 100, 'Contract Start Date': '2026-01-01', 'Contract End Date': '2026-12-31' }] }
  ]);
  assert.equal(result.findings.some((finding) => finding.category === 'Contract price variance'), false);
});

test('does not infer overdue delivery when no goods-receipt dataset was uploaded', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme', 'Promised Date': '2020-01-01' }] }
  ]);
  assert.equal(result.findings.some((finding) => finding.category === 'Overdue order awaiting receipt confirmation'), false);
});

test('normalises Nigerian day-first dates and currency-formatted amounts', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{ 'PO Number': 'PO-1', Supplier: 'Acme', 'PO Date': '05/01/2026', 'Ordered Qty': '2', 'PO Unit Price': '₦600.00', Currency: 'NGN', Department: 'Operations' }] },
    { name: 'budgets.csv', dataset: 'budgets', records: [{ 'Budget ID': 'B-1', 'Budget Amount': '1,000.00', 'Period Start': '01/01/2026', 'Period End': '31/12/2026', 'Budget Status': 'Approved', Currency: 'NGN', Department: 'Operations' }] }
  ]);
  const overrun = result.findings.find((finding) => finding.category === 'Purchase commitments exceed approved budget');
  assert.ok(overrun);
  assert.equal(overrun.evidence.committedAmount, 1200);
  assert.equal(overrun.evidence.overrunAmount, 200);
  assert.ok(result.warnings.some((warning) => warning.includes('day-first')));
});


test('a dated receipt with no mapped quantity does not create a short-delivery finding', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-100', Supplier: 'Vendor A', 'Ordered Qty': 10, 'Promised Date': '2020-01-10' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-100', 'Received Date': '2020-01-12' }
    ] }
  ]);
  assert.equal(result.findings.some((finding) => finding.category === 'Short delivery'), false);
  assert.ok(result.warnings.some((warning) => warning.includes('accepted/received quantity is missing')));
});

test('a verified receipt quantity below the ordered quantity can create a short-delivery finding', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-100', Supplier: 'Vendor A', 'Ordered Qty': 10, 'Promised Date': '2020-01-10' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-100', 'Received Qty': 5, 'Received Date': '2020-01-12' }
    ] }
  ]);
  const finding = result.findings.find((item) => item.category === 'Short delivery');
  assert.ok(finding);
  assert.equal(finding.evidenceRecords[0].evidence.shortfall, 5);
});

test('reports unique purchase orders and explicit linked versus unmatched cross-dataset rows', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', 'Requisition ID': 'REQ-1', Supplier: 'Acme' },
      { 'PO Number': 'PO-2', 'Requisition ID': 'REQ-2', Supplier: 'Beta' },
      { 'PO Number': 'PO-1', 'Requisition ID': 'REQ-1', Supplier: 'Acme' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-1', 'Received Qty': 2 },
      { 'PO Number': 'PO-X', 'Received Qty': 1 },
      { 'PO Number': '', 'Received Qty': 3 }
    ] },
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-1', 'PO Number': 'PO-1', 'Invoice Amount': 10 },
      { 'Invoice Number': 'INV-2', 'PO Number': 'PO-2', 'Invoice Amount': 20 }
    ] },
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Payment Reference': 'PAY-1', 'Invoice Number': 'INV-1', Amount: 10 },
      { 'Payment Reference': 'PAY-X', 'Invoice Number': 'INV-X', Amount: 5 }
    ] },
    { name: 'requisitions.csv', dataset: 'requisitions', records: [
      { 'Requisition ID': 'REQ-1', 'Requisition Status': 'Approved' }
    ] }
  ]);
  const metrics = result.summary.reconciliation;
  assert.equal(result.rowCount, 11);
  assert.equal(metrics.uniquePurchaseOrders, 2);
  assert.deepEqual(metrics.relationships.receiptsToOrders, {
    sourceRows: 3, identifiedRows: 2, linkedRows: 1, unmatchedIdentifiedRows: 1, distinctLinkedKeys: 1
  });
  assert.equal(metrics.relationships.invoicesToOrders.linkedRows, 2);
  assert.equal(metrics.relationships.paymentsToInvoices.linkedRows, 1);
  assert.equal(metrics.relationships.paymentsToInvoices.unmatchedIdentifiedRows, 1);
  assert.equal(metrics.relationships.requisitionsToOrders.linkedRows, 2);
});


test('detects all six demo control issues and counts distinct purchase orders with findings', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-SAMPLE-108', Supplier: 'Northstar Supplies', Product: 'Rice', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-10', 'Ordered Qty': 100, 'PO Unit Price': 1000, 'PO Total Amount': 100000, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-106-A', Supplier: 'Greenfield Trading', Product: 'Beans', 'PO Date': '2026-01-01', 'Ordered Qty': 10, 'PO Unit Price': 1250, 'PO Total Amount': 12500, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-106', Supplier: 'Greenfield Trading', Product: 'Beans', 'PO Date': '2026-02-01', 'Ordered Qty': 10, 'PO Unit Price': 1400, 'PO Total Amount': 14000, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-104', Supplier: 'Northstar Supplies', Product: 'Oil', 'PO Date': '2026-02-01', 'Ordered Qty': 100, 'PO Unit Price': 2500, 'PO Total Amount': 250000, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-103', Supplier: 'Greenfield Trading', Product: 'Sugar', 'PO Date': '2026-02-01', 'Ordered Qty': 10, 'PO Unit Price': 1000, 'PO Total Amount': 10000, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-102', Supplier: 'Westline Partners', Product: 'Flour', 'PO Date': '2026-02-01', 'Ordered Qty': 10, 'PO Unit Price': 1000, 'PO Total Amount': 10000, Currency: 'NGN' },
      { 'PO Number': 'PO-SAMPLE-101', Supplier: 'Westline Partners', Product: 'Salt', 'PO Date': '2026-02-01', 'Ordered Qty': 10, 'PO Unit Price': 1000, 'PO Total Amount': 10000, Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-SAMPLE-108', 'Received Qty': 80, 'Received Date': '2026-01-12' },
      { 'PO Number': 'PO-SAMPLE-103', 'Received Qty': 10, 'Received Date': '2026-02-10' }
    ] },
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-SAMPLE-104', 'PO Number': 'PO-SAMPLE-104', Supplier: 'Northstar Supplies', 'Invoice Qty': 100, 'Invoice Unit Price': 2750, 'Invoice Amount': 275000, Currency: 'NGN' },
      { 'Invoice Number': 'INV-SAMPLE-103', 'PO Number': 'PO-SAMPLE-103', Supplier: 'Greenfield Trading', 'Invoice Qty': 10, 'Invoice Amount': 10000, Currency: 'NGN' }
    ] },
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Payment Reference': 'PAY-SAMPLE-103', 'Invoice Number': 'INV-SAMPLE-103', 'PO Number': 'PO-SAMPLE-103', Supplier: 'Greenfield Trading', Amount: 10000, 'Payment Date': '2026-02-08', Currency: 'NGN' }
    ] },
    { name: 'approvals.csv', dataset: 'approvals', records: [
      { 'PO Number': 'PO-SAMPLE-102', 'Requested At': '2026-02-01', 'Completed At': '2026-02-12', Approval: 'Approved' }
    ] }
  ]);
  const categories = new Set(result.findings.map((finding) => finding.category));
  for (const category of [
    'Short delivery',
    'Unit price increased across repeat orders',
    'Invoice amount exceeds purchase-order amount',
    'Payment made before goods receipt',
    'Slow approvals',
    'Missing purchase-order approval evidence'
  ]) assert.ok(categories.has(category), 'missing demo detector: ' + category);
  assert.equal(result.summary.totalOrders, 7);
  assert.equal(result.summary.ordersWithFinding, 7);
  assert.equal(result.summary.ordersWithoutFinding, 0);
});


test('the actual dashboard demo fixture keeps three findings and distinct procurement value metrics', () => {
  const result = analyseProcurementDatasets(demoProcurementFiles);
  const categories = new Set(result.findings.map((finding) => finding.category));
  for (const category of [
    'Short delivery',
    'Unit price increased across repeat orders',
    'Slow approvals'
  ]) assert.ok(categories.has(category), 'dashboard demo is missing: ' + category);
  assert.equal(result.findings.length, 3);
  assert.equal(result.summary.totalOrders, 7);
  assert.equal(result.summary.ordersWithFinding, 3);
  assert.equal(result.summary.ordersWithoutFinding, 4);
  assert.equal(result.summary.totalOrderValue, 240306500);
  assert.equal(result.summary.affectedOrderValue, 240024000);
  assert.equal(result.summary.potentialExposure, 48000000);
});


test('reports distinct affected purchase orders and their full PO value separately from exposure', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', Supplier: 'Acme', Product: 'Item A', 'Ordered Qty': 10, 'PO Unit Price': 100, 'PO Total Amount': 1000, 'Promised Date': '2026-01-01', Currency: 'NGN' },
      { 'PO Number': 'PO-1', Supplier: 'Acme', Product: 'Item B', 'Ordered Qty': 5, 'PO Unit Price': 200, 'PO Total Amount': 1000, 'Promised Date': '2026-01-01', Currency: 'NGN' },
      { 'PO Number': 'PO-2', Supplier: 'Beta', 'Ordered Qty': 5, 'PO Unit Price': 200, 'PO Total Amount': 1000, 'Promised Date': '2026-01-01', Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-1', 'Received Qty': 8, 'Received Date': '2026-01-10' },
      { 'PO Number': 'PO-2', 'Received Qty': 5, 'Received Date': '2026-01-01' }
    ] }
  ]);
  assert.equal(result.summary.totalOrders, 2);
  assert.equal(result.summary.ordersWithFinding, 1);
  assert.equal(result.summary.ordersWithoutFinding, 1);
  assert.equal(result.summary.totalOrderValue, 2000);
  assert.equal(result.summary.purchaseOrdersWithValue, 2);
  assert.equal(result.summary.affectedOrderValue, 1000);
  assert.notEqual(result.summary.affectedOrderValue, result.summary.potentialExposure);
});

test('maps NGN-suffixed PO amount fields, supplier IDs and short-delivery exposure', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [{
      po_id: 'PO-NG-1', supplier_id: 'SUP-001', ordered_quantity: 10,
      unit_price_ngn: 250, subtotal_ngn: 2500, total_amount_ngn: 2687.5,
      currency: 'NGN', expected_delivery_date: '2026-01-10'
    }] },
    { name: 'receipts.csv', dataset: 'receipts', records: [{
      po_id: 'PO-NG-1', supplier_id: 'SUP-001', accepted_qty: 8,
      received_date: '2026-01-11'
    }] }
  ]);
  assert.equal(result.suppliers[0].supplier, 'SUP-001');
  assert.equal(result.summary.totalOrderValue, 2500);
  assert.equal(result.summary.purchaseOrdersWithValue, 1);
  assert.equal(result.summary.potentialExposure, 500);
  const shortDelivery = result.findings.find((item) => item.category === 'Short delivery');
  assert.ok(shortDelivery);
  assert.equal(shortDelivery.evidenceRecords[0].evidence.potentialExposure, 500);
  assert.equal(shortDelivery.evidenceRecords[0].evidence.currency, 'NGN');
});

test('calculates financial summaries separately for each source currency without mixing totals', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'NG-1', Supplier: 'Acme', 'PO Total Amount': 100, Currency: 'NGN' },
      { 'PO Number': 'US-1', Supplier: 'Beta', 'PO Total Amount': 200, Currency: 'USD' }
    ] }
  ]);
  assert.equal(result.summary.totalOrderValue, null);
  assert.deepEqual(result.summary.currencies, ['NGN', 'USD']);
  assert.equal(result.summary.currencySummaries.NGN.totalOrderValue, 100);
  assert.equal(result.summary.currencySummaries.USD.totalOrderValue, 200);
  assert.equal(result.summary.currencySummaries.NGN.currency, 'NGN');
  assert.equal(result.summary.currencySummaries.USD.currency, 'USD');
});

test('recalculates currency totals from previously saved canonical source-table rows', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders', dataset: 'orders', records: [
      { poId: 'NG-1', supplier: 'Acme', total: 125, currency: 'NGN' },
      { poId: 'US-1', supplier: 'Beta', total: 250, currency: 'USD' }
    ] }
  ]);
  assert.equal(result.summary.currencySummaries.NGN.totalOrderValue, 125);
  assert.equal(result.summary.currencySummaries.USD.totalOrderValue, 250);
});
