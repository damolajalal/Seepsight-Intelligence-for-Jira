// Synthetic demo fixture shared by the preview workspace and regression tests.
export const demoProcurementFiles = [
  { name: 'orders.csv', dataset: 'orders', records: [
    { 'PO Number': 'PO-SAMPLE-108', Supplier: 'Northstar Supplies', Product: 'Rice', 'PO Date': '2026-01-01', 'Promised Date': '2026-01-12', 'Ordered Qty': 100, 'PO Unit Price': 2400000, 'PO Total Amount': 240000000, Currency: 'NGN' },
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
    { 'Invoice Number': 'INV-SAMPLE-104', 'PO Number': 'PO-SAMPLE-104', Supplier: 'Northstar Supplies', 'Invoice Qty': 100, 'Invoice Unit Price': 2500, 'Invoice Amount': 250000, Currency: 'NGN' },
    { 'Invoice Number': 'INV-SAMPLE-103', 'PO Number': 'PO-SAMPLE-103', Supplier: 'Greenfield Trading', 'Invoice Qty': 10, 'Invoice Amount': 10000, Currency: 'NGN' }
  ] },
  { name: 'payments.csv', dataset: 'payments', records: [
    { 'Payment Reference': 'PAY-SAMPLE-103', 'Invoice Number': 'INV-SAMPLE-103', 'PO Number': 'PO-SAMPLE-103', Supplier: 'Greenfield Trading', Amount: 10000, 'Payment Date': '2026-02-11', Currency: 'NGN' }
  ] },
  { name: 'approvals.csv', dataset: 'approvals', records: [
    { 'PO Number': 'PO-SAMPLE-108', 'Requested At': '2026-01-01', 'Completed At': '2026-01-02', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-106-A', 'Requested At': '2026-01-01', 'Completed At': '2026-01-02', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-106', 'Requested At': '2026-02-01', 'Completed At': '2026-02-02', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-104', 'Requested At': '2026-02-01', 'Completed At': '2026-02-02', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-103', 'Requested At': '2026-02-01', 'Completed At': '2026-02-02', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-102', 'Requested At': '2026-02-01', 'Completed At': '2026-02-12', Approval: 'Approved' },
    { 'PO Number': 'PO-SAMPLE-101', 'Requested At': '2026-02-01', 'Completed At': '2026-02-02', Approval: 'Approved' }
  ] }
];
