import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseProcurementDatasets, classifyProcurementDataset } from '../static/dashboard/multi-dataset-analysis.mjs';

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


test('dashboard summary reports order count, distinct affected orders and purchasing value', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' },
      { 'PO Number': 'PO-2', Supplier: 'Beta', 'PO Date': '2026-01-01', 'Promised Date': '2027-01-02', 'Ordered Qty': 20, 'Unit Price': 100, Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-1', 'Received Date': '2026-01-05', 'Received Qty': 10 }
    ] }
  ]);
  assert.equal(result.summary.totalOrders, 2);
  assert.equal(result.summary.ordersWithIssues, 1);
  assert.equal(result.summary.totalSpend, 3000);
  assert.equal(result.summary.currency, 'NGN');
  assert.deepEqual(result.summary.categoryDistribution, [{ category: 'Late delivery', count: 1 }]);
});


test('does not allocate PO-level receipts across multiple product lines without matching product keys', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-AMB', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' },
      { 'PO Number': 'PO-AMB', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Ordered Qty': 20, 'Unit Price': 200, Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-AMB', 'Received Date': '2026-01-02', 'Accepted Qty': 10 }
    ] }
  ]);
  assert.equal(result.findings.some((finding) => finding.category === 'Short delivery' || finding.category === 'Overdue order awaiting receipt confirmation'), false);
  assert.ok(result.warnings.some((warning) => warning.includes('PO-AMB') && warning.includes('ambiguous receipt')));
});

test('matches receipt quantities to product lines when a purchase order has multiple products', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-MULTI', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Product ID': 'P-A', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' },
      { 'PO Number': 'PO-MULTI', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Product ID': 'P-B', 'Ordered Qty': 20, 'Unit Price': 200, Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-MULTI', 'Product ID': 'P-A', 'Received Date': '2026-01-02', 'Accepted Qty': 10 },
      { 'PO Number': 'PO-MULTI', 'Product ID': 'P-B', 'Received Date': '2026-01-02', 'Accepted Qty': 10 }
    ] }
  ]);
  const shortDelivery = result.findings.find((finding) => finding.category === 'Short delivery');
  assert.ok(shortDelivery);
  assert.equal(shortDelivery.evidence.shortfall, 10);
  assert.equal(shortDelivery.evidence.potentialExposure, 2000);
  assert.equal(result.summary.potentialExposure, 2000);
  assert.equal(result.summary.totalOrders, 1);
});

test('calculates short-delivery exposure from the linked purchase-order unit price', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-SHORT', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-02', 'Ordered Qty': 100, 'Unit Price': 250, Currency: 'NGN' }
    ] },
    { name: 'receipts.csv', dataset: 'receipts', records: [
      { 'PO Number': 'PO-SHORT', 'Received Date': '2026-01-02', 'Accepted Qty': 80 }
    ] }
  ]);
  const finding = result.findings.find((item) => item.category === 'Short delivery');
  assert.equal(finding.evidence.shortfall, 20);
  assert.equal(finding.evidence.potentialExposure, 5000);
  assert.equal(finding.evidence.currency, 'NGN');
  assert.equal(result.summary.potentialExposure, 5000);
  assert.equal(result.suppliers[0].potentialExposure, 5000);
});

test('counts purchase orders affected by invoice findings in the executive KPI', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-1', Supplier: 'Acme', 'PO Date': '2026-01-01', 'Promised Date': '2027-01-02', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' }
    ] },
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-1', 'PO Number': 'PO-1', Supplier: 'Acme', 'Invoice Qty': 10, 'Invoice Unit Price': 120, 'Invoice Amount': 1200, Currency: 'NGN' }
    ] }
  ]);
  assert.equal(result.findings.some((finding) => finding.category === 'Invoice price above PO price'), true);
  assert.equal(result.summary.ordersWithIssues, 1);
});

test('joins product, branch and price-amendment datasets to purchase orders', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-9', Supplier: 'Acme', 'PO Date': '2026-02-01', 'Ordered Qty': 5, 'Unit Price': 150, Currency: 'NGN', 'Product ID': 'P-1', 'Branch ID': 'B-1' }
    ] },
    { name: 'products.csv', dataset: 'products', records: [
      { 'Product ID': 'P-1', 'Product Name': 'Rice', 'Standard Unit Cost': 100 }
    ] },
    { name: 'branches.csv', dataset: 'branches', records: [
      { 'Branch ID': 'B-1', 'Branch Name': 'Kano' }
    ] },
    { name: 'price_amendments.csv', dataset: 'price_amendments', records: [
      { 'PO Number': 'PO-9', 'Original Unit Price': 100, 'Amended Unit Price': 150, 'Approval Status': 'Pending' }
    ] },
    { name: 'inventory.csv', dataset: 'inventory', records: [
      { 'Product ID': 'P-1', 'Product Name': 'Rice', 'Stock on Hand': 4, 'Reorder Level': 10, 'As Of Date': '2026-02-01' }
    ] }
  ]);
  assert.equal(result.relationships.ordersToProducts, 1);
  assert.equal(result.relationships.ordersToBranches, 1);
  assert.equal(result.relationships.ordersToPriceAmendments, 1);
  const amendment = result.findings.find((finding) => finding.category === 'Purchase price change without approved amendment');
  assert.ok(amendment);
  assert.equal(amendment.evidence.potentialExposure, 250);
  const stock = result.findings.find((finding) => finding.category === 'Inventory at or below reorder level');
  assert.ok(stock);
  assert.equal(stock.evidence.product, 'Rice');
  assert.equal(stock.evidence.linkedPurchaseOrders[0].poId, 'PO-9');
  assert.equal(result.warnings.some((warning) => /dedicated control checks are not yet enabled/.test(warning)), false);
});


test('keeps top supplier exposure in the compact executive summary', () => {
  const result = analyseProcurementDatasets([
    { name: 'orders.csv', dataset: 'orders', records: [
      { 'PO Number': 'PO-A', Supplier: 'Alpha', 'PO Date': '2026-01-01', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' },
      { 'PO Number': 'PO-B', Supplier: 'Beta', 'PO Date': '2026-01-01', 'Ordered Qty': 10, 'Unit Price': 100, Currency: 'NGN' }
    ] },
    { name: 'invoices.csv', dataset: 'invoices', records: [
      { 'Invoice Number': 'INV-A', 'PO Number': 'PO-A', Supplier: 'Alpha', 'Invoice Amount': 1000, Currency: 'NGN' },
      { 'Invoice Number': 'INV-B', 'PO Number': 'PO-B', Supplier: 'Beta', 'Invoice Amount': 1000, Currency: 'NGN' }
    ] },
    { name: 'payments.csv', dataset: 'payments', records: [
      { 'Payment Reference': 'PAY-A', 'Invoice Number': 'INV-A', Supplier: 'Alpha', Amount: 1500, Currency: 'NGN' },
      { 'Payment Reference': 'PAY-B', 'Invoice Number': 'INV-B', Supplier: 'Beta', Amount: 1200, Currency: 'NGN' }
    ] }
  ]);
  assert.equal(result.summary.topSuppliers[0].supplier, 'Alpha');
  assert.equal(result.summary.topSuppliers[0].potentialExposure, 500);
  assert.equal(result.summary.topSuppliers[1].supplier, 'Beta');
  assert.equal(result.summary.topSuppliers[1].potentialExposure, 200);
});
