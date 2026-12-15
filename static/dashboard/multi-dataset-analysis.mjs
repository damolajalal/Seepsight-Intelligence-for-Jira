const DATASETS = {
  orders: {
    label: 'Purchase orders',
    aliases: {
      poId: ['po_id','po_number','purchase_order','purchase_order_id','order_id','order_number','po_no'],
      supplier: ['supplier','supplier_name','vendor','vendor_name','payee'],
      supplierId: ['supplier_id','vendor_id','vendor_code'],
      product: ['product','product_name','item','item_description','sku','material'],
      quantity: ['ordered_qty','quantity_ordered','ordered_quantity','po_quantity','order_quantity','qty_ordered','quantity','qty'],
      unitPrice: ['po_unit_price','unit_price_ngn','unit_price','unit_cost','agreed_price','contract_price','price'],
      total: ['po_total_amount','purchase_order_amount','po_amount','subtotal_ngn','total_amount_ngn','order_amount','total_amount','order_value','po_value','total_value'],
      date: ['po_date','order_date','date_ordered','created_date'],
      promised: ['promised_date','expected_delivery_date','due_date','delivery_due_date'],
      receivedDate: ['received_date','actual_delivery_date','delivery_date'],
      contractId: ['contract_id','agreement_id'],
      currency: ['currency','currency_code'],
      department: ['department','dept','cost_centre','cost_center'],
      branchId: ['branch_id','site_id','location_id'],
      category: ['category','commodity_category'],
      requisitionId: ['requisition_id','requisition_number','request_id'],
      status: ['po_status','order_status']
    }
  },
  receipts: {
    label: 'Goods receipts',
    aliases: {
      poId: ['po_id','po_number','purchase_order','order_id'],
      receiptId: ['receipt_id','grn_number','grn','goods_receipt_id'],
      supplierId: ['supplier_id','vendor_id'],
      product: ['product','product_name','item','sku','material'],
      received: ['received_qty','quantity_received','delivered_qty','qty_received','grn_qty'],
      accepted: ['accepted_qty','quantity_accepted','approved_qty'],
      rejected: ['rejected_qty','quantity_rejected'],
      quality: ['quality_status','inspection_status'],
      date: ['received_date','receipt_date','delivery_date','grn_date']
    }
  },
  invoices: {
    label: 'Supplier invoices',
    aliases: {
      invoiceId: ['invoice_id','invoice_number','invoice_no','bill_number','document_number'],
      poId: ['po_id','po_number','purchase_order','order_id'],
      supplier: ['supplier','supplier_name','vendor','vendor_name','payee'],
      supplierId: ['supplier_id','vendor_id'],
      product: ['product','product_name','item','sku','material'],
      quantity: ['invoice_qty','invoiced_qty','billed_qty','quantity_billed','quantity'],
      unitPrice: ['invoice_unit_price','unit_price','billed_unit_price','invoice_price','rate'],
      amount: ['invoice_amount','invoice_total','total_amount','gross_amount','amount'],
      currency: ['currency','currency_code'],
      date: ['invoice_date','bill_date','date_invoiced'],
      dueDate: ['due_date','payment_due_date','settlement_due_date','due_date_for_payment']
    }
  },
  payments: {
    label: 'Payments',
    aliases: {
      paymentId: ['payment_id','payment_reference','transaction_id','bank_reference','reference'],
      invoiceId: ['invoice_id','invoice_number','invoice_no','bill_number'],
      poId: ['po_id','po_number','purchase_order','order_id'],
      supplier: ['supplier','supplier_name','vendor','payee'],
      supplierId: ['supplier_id','vendor_id'],
      amount: ['payment_amount','amount_paid','paid_amount','amount','transaction_amount'],
      currency: ['currency','currency_code'],
      status: ['payment_status','status','transaction_status'],
      date: ['payment_date','paid_date','transaction_date']
    }
  },
  suppliers: {
    label: 'Supplier master',
    aliases: {
      supplier: ['supplier','supplier_name','vendor','vendor_name'],
      supplierId: ['supplier_id','vendor_id','supplier_code'],
      status: ['supplier_status','approval_status','status','vendor_status'],
      country: ['supplier_country','country']
    }
  },
  contracts: {
    label: 'Contracts',
    aliases: {
      contractId: ['contract_id','agreement_id','contract_number'],
      supplier: ['supplier','supplier_name','vendor'],
      supplierId: ['supplier_id','vendor_id'],
      product: ['product','item','sku','material'],
      unitPrice: ['contract_unit_price','unit_price','agreed_price','contract_price'],
      start: ['contract_start_date','start_date','valid_from'],
      end: ['contract_end_date','end_date','valid_to','expiry_date'],
      status: ['contract_status','status'],
      currency: ['currency','currency_code']
    }
  },
  budgets: {
    label: 'Approved budgets',
    aliases: {
      budgetId: ['budget_id','budget_reference'],
      amount: ['budget_amount','approved_budget','budget','amount'],
      start: ['period_start','start_date','budget_start'],
      end: ['period_end','end_date','budget_end'],
      status: ['budget_status','approval_status','status'],
      currency: ['currency','currency_code'],
      department: ['department','dept','cost_centre','cost_center'],
      category: ['category','commodity_category'],
      branchId: ['branch_id','site_id','location_id']
    }
  },
  requisitions: {
    label: 'Purchase requisitions',
    aliases: {
      requisitionId: ['requisition_id','requisition_number','request_id'],
      poId: ['po_id','po_number','purchase_order'],
      status: ['requisition_status','approval_status','status'],
      supplier: ['supplier','supplier_name','vendor'],
      date: ['requisition_date','request_date']
    }
  },
  returns: {
    label: 'Supplier returns',
    aliases: {
      returnId: ['return_id','return_number','credit_note'],
      poId: ['po_id','po_number','purchase_order'],
      supplier: ['supplier','supplier_name','vendor'],
      supplierId: ['supplier_id','vendor_id'],
      date: ['return_date','date_returned']
    }
  },
  approvals: {
    label: 'Approval history',
    aliases: {
      approvalId: ['approval_event_id','approval_id','event_id'],
      poId: ['po_id','po_number','purchase_order'],
      invoiceId: ['invoice_id','invoice_number'],
      requested: ['approval_requested_at','requested_at','submitted_at','request_date'],
      completed: ['approval_completed_at','completed_at','approved_at','decision_date'],
      status: ['approval_status','status','decision'],
      approver: ['approver_name','approver','approved_by']
    }
  },
  products: {
    label: 'Products / items',
    aliases: {
      productId: ['product_id','sku','item_id','material_id'],
      product: ['product','product_name','item','description','material'],
      unitPrice: ['standard_unit_cost','unit_cost','standard_price'],
      reorder: ['reorder_level','reorder_point','minimum_stock']
    }
  },
  inventory: {
    label: 'Inventory / stock',
    aliases: {
      productId: ['product_id','sku','item_id'],
      product: ['product','product_name','item'],
      onHand: ['stock_on_hand','quantity_on_hand','on_hand','available_stock'],
      reorder: ['reorder_level','reorder_point','minimum_stock'],
      date: ['as_of_date','snapshot_date','stock_date']
    }
  },
  quotations: {
    label: 'Quotations / bids',
    aliases: {
      quoteId: ['quote_id','quotation_id','bid_id'],
      requisitionId: ['requisition_id','request_id'],
      supplier: ['supplier','supplier_name','vendor'],
      product: ['product','item','sku'],
      unitPrice: ['quote_unit_price','unit_price','quoted_price'],
      currency: ['currency','currency_code']
    }
  },
  branches: {
    label: 'Branches / locations',
    aliases: {
      branchId: ['branch_id','site_id','location_id'],
      branch: ['branch','branch_name','site','location'],
      region: ['region','state','province']
    }
  },
  price_amendments: {
    label: 'PO price amendments',
    aliases: {
      amendmentId: ['amendment_id','price_amendment_id'],
      poId: ['po_id','po_number','purchase_order'],
      contractId: ['contract_id','agreement_id'],
      originalPrice: ['original_unit_price','old_unit_price'],
      amendedPrice: ['amended_unit_price','new_unit_price','revised_price'],
      approvalStatus: ['approval_status','amendment_status','status'],
      effectiveDate: ['effective_date','amendment_date']
    }
  },
  market_prices: {
    label: 'Market prices',
    aliases: {
      productId: ['product_id','sku','item_id'],
      product: ['product','product_name','item','commodity'],
      marketPrice: ['market_price','benchmark_price','reference_price'],
      currency: ['currency','currency_code'],
      date: ['market_price_date','price_date','date'],
      source: ['market_source','source','provider']
    }
  }
};

const REQUIRED_FIELDS = {
  orders: ['poId', 'supplier', 'date', 'quantity', 'unitPrice'],
  receipts: ['poId'],
  invoices: ['invoiceId', 'poId', 'quantity', 'unitPrice', 'amount'],
  payments: ['paymentId', 'invoiceId', 'amount'],
  suppliers: ['supplier', 'status'],
  contracts: ['contractId', 'unitPrice'],
  approvals: ['requested', 'completed'],
  inventory: ['productId', 'onHand', 'reorder', 'date'],
  requisitions: ['requisitionId', 'status'],
  returns: ['returnId', 'supplierId'],
  budgets: ['amount', 'start', 'end', 'status', 'currency']
};
const ACTIVE_DATASET_CHECKS = new Set(['orders', 'receipts', 'invoices', 'payments', 'suppliers', 'contracts', 'approvals', 'inventory', 'requisitions', 'returns', 'budgets']);

const norm = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s\-/]+/g, '_').replace(/[^a-z0-9_]/g, '');
const key = (value) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const num = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  let raw = String(value ?? '').trim().replace(/[₦$€£\s]/g, '').replace(/\((.*)\)/, '-$1');
  if (!raw) return null;
  const lastComma = raw.lastIndexOf(','), lastDot = raw.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    raw = lastComma > lastDot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  } else if (lastComma >= 0) {
    raw = /,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : raw.replace(/,/g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};
const dateValue = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 20000 && value <= 100000) return new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    const numericDate = new Date(value);
    return Number.isNaN(numericDate.getTime()) ? null : numericDate;
  }
  const raw = String(value).trim();
  const dayFirst = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dayFirst) {
    const first = Number(dayFirst[1]), second = Number(dayFirst[2]), year = Number(dayFirst[3]);
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? parsed : null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export function classifyProcurementDataset(filename, records) {
  const name = norm(filename);
  const headers = new Set((records || []).flatMap((row) => Object.keys(row || {}).map(norm)));
  const scores = Object.entries(DATASETS).map(([type, config]) => {
    const nameHit = name.includes(type.slice(0, -1)) || name.includes(type);
    const aliasHits = Object.values(config.aliases).flat().filter((alias) => headers.has(norm(alias))).length;
    return { type, score: aliasHits + (nameHit ? 3 : 0) };
  }).sort((a, b) => b.score - a.score);
  return scores[0]?.score > 0 ? scores[0].type : null;
}

function mapRows(type, records) {
  const aliases = DATASETS[type].aliases;
  const headers = [...new Set(records.flatMap((row) => Object.keys(row || {})))];
  const mapped = {};
  for (const [field, candidates] of Object.entries(aliases)) {
    const match = headers.find((header) => candidates.includes(norm(header)) || norm(header) === norm(field));
    if (match) mapped[field] = match;
  }
  return {
    rows: records.map((row, index) => ({ ...Object.fromEntries(Object.entries(mapped).map(([field, column]) => [field, row[column]])), _sourceRow: index + 2 })),
    mapped: Object.fromEntries(Object.entries(mapped).map(([field, column]) => [field, column])),
    unmapped: headers.filter((header) => !Object.values(mapped).includes(header))
  };
}

function finding(category, title, supplier, reference, evidence, source) {
  return { id: 'MULTI-' + (source.findings.length + 1), category, title, supplier: supplier || 'Unspecified supplier', reference: reference || 'Not supplied', severity: 'Medium', evidence, sourceDataset: source.dataset, sourceRow: source.row || null, status: 'Needs verification' };
}

export function analyseProcurementDatasets(files, options = {}) {
  if (!Array.isArray(files) || !files.length) throw new Error('Select at least one procurement dataset.');
  const tables = {}, mappings = {}, warnings = [], datasetSummary = [];
  let totalRows = 0;
  for (const file of files) {
    const type = file.dataset || classifyProcurementDataset(file.name, file.records);
    if (!type || !DATASETS[type]) {
      warnings.push(`Could not identify the dataset type for ${file.name}. Choose its type before analysis.`);
      continue;
    }
    if (!Array.isArray(file.records) || !file.records.length) {
      warnings.push(`${file.name} contains no data rows and was skipped.`);
      continue;
    }
    const parsed = mapRows(type, file.records);
    const dateFields = ['date','promised','receivedDate','start','end','requested','completed'];
    const ambiguousDate = parsed.rows.some((row) => dateFields.some((field) => {
      const raw = String(row[field] ?? '').trim();
      const match = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
      return match && Number(match[1]) <= 12 && Number(match[2]) <= 12;
    }));
    if (ambiguousDate) warnings.push(`${file.name}: ambiguous slash dates are interpreted day-first (DD/MM/YYYY); confirm the source date convention before relying on date-based findings.`);
    const missingRequired = (REQUIRED_FIELDS[type] || []).filter((field) => !parsed.mapped[field]);
    if (type === 'receipts' && !parsed.mapped.accepted && !parsed.mapped.received) warnings.push(`${file.name}: accepted/received quantity is missing; three-way quantity matching cannot run reliably.`);
    if (missingRequired.length) warnings.push(`${file.name}: required fields not mapped (${missingRequired.join(', ')}); dependent checks may be skipped.`);
    if (!ACTIVE_DATASET_CHECKS.has(type)) warnings.push(`${file.name}: this dataset was retained, but its dedicated control checks are not yet enabled in the Jira-native port.`);
    tables[type] ||= [];
    const offset = tables[type].length;
    tables[type].push(...parsed.rows.map((row) => ({ ...row, _file: file.name, _sourceRow: row._sourceRow })));
    mappings[type] = parsed.mapped;
    totalRows += parsed.rows.length;
    datasetSummary.push({ name: file.name, type, label: DATASETS[type].label, rows: parsed.rows.length, mappedFields: Object.keys(parsed.mapped), unmappedFields: parsed.unmapped });
    if (!Object.keys(parsed.mapped).length) warnings.push(`${file.name}: no recognised columns were mapped; review its headers.`);
  }

  const highRiskCategories = new Set([
    'Duplicate invoice', 'Duplicate payment reference', 'Invoice payment overage',
    'Payment without matching invoice', 'Purchase against rejected requisition',
    'Purchase from non-approved supplier', 'Purchase against expired contract',
    'Purchase commitments exceed approved budget'
  ]);
  const findings = [];
  const push = (category, title, supplier, reference, evidence, dataset, row) => {
    const supplierName = supplier || row?.supplier || row?.supplierId || 'Unspecified supplier';
    const record = { title, supplier: supplierName, reference: reference || 'Not supplied', purchaseOrder: row?.poId || evidence?.purchaseOrder || evidence?.poId || null, evidence: evidence || {}, sourceDataset: dataset || null, sourceFile: row?._file || null, sourceRow: row?._sourceRow || null };
    let grouped = findings.find((item) => item.category === category);
    if (!grouped) {
      grouped = { id: `MULTI-${findings.length + 1}`, category, title: category, supplier: supplierName, supplierNames: [], reference: record.reference, severity: highRiskCategories.has(category) ? 'High' : 'Medium', evidence: record.evidence, evidenceRecords: [], affectedRecords: 0, sourceDataset: dataset || null, sourceFile: record.sourceFile, sourceRow: record.sourceRow, sourceFiles: [], status: 'Needs verification' };
      findings.push(grouped);
    }
    grouped.evidenceRecords.push(record);
    grouped.affectedRecords = grouped.evidenceRecords.length;
    if (!grouped.supplierNames.includes(supplierName)) grouped.supplierNames.push(supplierName);
    grouped.supplier = grouped.supplierNames.length > 1 ? 'Multiple suppliers' : supplierName;
    grouped.sourceFiles = [...new Set(grouped.evidenceRecords.map((item) => item.sourceFile).filter(Boolean))];
    grouped.reference = grouped.affectedRecords === 1 ? record.reference : `${grouped.affectedRecords} affected records`;
    return grouped;
  };
  const orders = tables.orders || [], invoices = tables.invoices || [], receipts = tables.receipts || [], payments = tables.payments || [];
  const suppliers = tables.suppliers || [], contracts = tables.contracts || [];
  const receiptsByPo = new Map();
  for (const receipt of receipts) {
    const poKey = key(receipt.poId);
    if (poKey) { const group = receiptsByPo.get(poKey) || []; group.push(receipt); receiptsByPo.set(poKey, group); }
  }
  const ordersByPo = new Map();
  for (const order of orders) {
    const poKey = key(order.poId);
    if (poKey) { const group = ordersByPo.get(poKey) || []; group.push(order); ordersByPo.set(poKey, group); }
  }
  const asOf = new Date();
  for (const order of orders) {
    const promised = dateValue(order.promised);
    if (!promised) continue;
    const matchingReceipts = receiptsByPo.get(key(order.poId)) || [];
    const actualDates = matchingReceipts.map((r) => dateValue(r.date)).filter(Boolean);
    if (actualDates.length) {
      const latest = new Date(Math.max(...actualDates.map((d) => d.getTime())));
      if (latest > promised) {
        const daysLate = Math.ceil((latest - promised) / 86400000);
        push('Late delivery', `Purchase order ${order.poId || ''} arrived ${daysLate} day(s) after its promised date`, order.supplier, order.poId, { promisedDate: order.promised, latestReceiptDate: latest.toISOString().slice(0,10), daysLate, receiptRows: matchingReceipts.map((r) => ({ file: r._file, row: r._sourceRow })) }, 'orders', order);
      }
    } else if (tables.receipts && promised < asOf) {
      const daysOverdue = Math.floor((asOf - promised) / 86400000);
      push('Overdue order awaiting receipt confirmation', `Purchase order ${order.poId || ''} is ${daysOverdue} day(s) past its promised date without a receipt record`, order.supplier, order.poId, { promisedDate: order.promised, asOfDate: asOf.toISOString().slice(0,10), daysOverdue, receiptConfirmation: 'Missing from uploaded receipt dataset' }, 'orders', order);
    }
    if (matchingReceipts.length) {
      const ordered = num(order.quantity);
      // A receipt date proves that a receipt document exists; it does not prove
      // how many units were received. Missing quantities must never become zero.
      const receiptQuantities = matchingReceipts.map((receipt) => num(receipt.accepted) ?? num(receipt.received));
      const quantitiesComplete = receiptQuantities.every((quantity) => quantity !== null);
      if (ordered !== null && quantitiesComplete && promised < asOf) {
        const accepted = matchingReceipts.reduce((sum, receipt, index) => {
          if (['rejected','poor','poor quality','failed','damaged','defective','unsatisfactory','not accepted'].includes(String(receipt.quality || '').trim().toLowerCase())) return sum;
          return sum + receiptQuantities[index];
        }, 0);
        if (accepted < ordered) {
          push('Short delivery', `Purchase order ${order.poId || ''} has fewer accepted units than ordered`, order.supplier, order.poId, { orderedQuantity: ordered, acceptedReceiptQuantity: accepted, shortfall: ordered - accepted, potentialExposure: num(order.unitPrice) === null ? null : (ordered - accepted) * num(order.unitPrice), currency: order.currency || null, receiptRows: matchingReceipts.map((r) => ({ file: r._file, row: r._sourceRow })) }, 'orders', order);
        }
      }
    }
  }
  const supplierMonthlyDelays = new Map();
  for (const order of orders) {
    const supplier = String(order.supplier || '').trim();
    const orderDate = dateValue(order.date), promised = dateValue(order.promised);
    const matchingReceipts = receiptsByPo.get(key(order.poId)) || [];
    const actualDates = matchingReceipts.map((receipt) => dateValue(receipt.date)).filter(Boolean);
    if (!supplier || !orderDate || !promised || !actualDates.length) continue;
    const actual = new Date(Math.max(...actualDates.map((date) => date.getTime())));
    const delay = (actual - promised) / 86400000;
    const month = orderDate.toISOString().slice(0, 7);
    const group = supplierMonthlyDelays.get(supplier) || new Map();
    const values = group.get(month) || [];
    values.push(delay); group.set(month, values); supplierMonthlyDelays.set(supplier, group);
  }
  for (const [supplier, months] of supplierMonthlyDelays) {
    const orderedMonths = [...months.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (orderedMonths.length < 6) continue;
    const window = 3;
    const average = (entries) => entries.reduce((sum, [, values]) => sum + values.reduce((total, value) => total + value, 0) / values.length, 0) / entries.length;
    const early = average(orderedMonths.slice(0, window));
    const recent = average(orderedMonths.slice(-window));
    const deterioration = recent - early;
    if (deterioration > 2) { const trendFinding = push('Supplier performance decline', `Average delivery delay for ${supplier} increased from ${early.toFixed(1)} to ${recent.toFixed(1)} days`, supplier, supplier, { earlyAverageDelayDays: Number(early.toFixed(2)), recentAverageDelayDays: Number(recent.toFixed(2)), deteriorationDays: Number(deterioration.toFixed(2)), earlyMonths: orderedMonths.slice(0, window).map(([month]) => month), recentMonths: orderedMonths.slice(-window).map(([month]) => month), minimumMonthsRequired: 6, supportingOrders: orders.filter((order) => key(order.supplier) === key(supplier)).map((order) => ({ purchaseOrder: order.poId, file: order._file, row: order._sourceRow })) }, 'orders', null); if (deterioration >= 5) trendFinding.severity = 'High'; }
  }
  if (tables.approvals) {
    const approvedPoKeys = new Set((tables.approvals || []).map((approval) => key(approval.poId)).filter(Boolean));
    for (const order of orders) {
      const poKey = key(order.poId);
      if (poKey && !approvedPoKeys.has(poKey)) push('Missing purchase-order approval evidence', `No approval record was found for purchase order ${order.poId}`, order.supplier, order.poId, { purchaseOrder: order.poId, approvalDataset: 'approvals', evidenceStatus: 'No matching approval row in uploaded approval history' }, 'orders', order);
    }
  }
  for (const approval of tables.approvals || []) {
    const requested = dateValue(approval.requested), completed = dateValue(approval.completed);
    if (!requested || !completed || completed < requested) continue;
    const days = (completed - requested) / 86400000;
    if (days > 5) {
      const order = (ordersByPo.get(key(approval.poId)) || [])[0];
      push('Slow approvals', `Approval for ${approval.poId || approval.invoiceId || 'procurement record'} took ${days.toFixed(1)} days`, order?.supplier, approval.poId, { requestedAt: approval.requested, completedAt: approval.completed, elapsedDays: Number(days.toFixed(2)), policyThresholdDays: 5, approver: approval.approver || null }, 'approvals', approval);
    }
  }
  const repeatOrderGroups = new Map();
  for (const order of orders) {
    const supplier = key(order.supplierId || order.supplier), product = key(order.product), currency = key(order.currency);
    const price = num(order.unitPrice), orderDate = dateValue(order.date);
    if (!supplier || !product || price === null || !orderDate) continue;
    const groupKey = [supplier, product, currency].join('|');
    const group = repeatOrderGroups.get(groupKey) || [];
    group.push({ order, price, orderDate }); repeatOrderGroups.set(groupKey, group);
  }
  for (const group of repeatOrderGroups.values()) {
    group.sort((a, b) => a.orderDate - b.orderDate);
    for (let index = 1; index < group.length; index += 1) {
      const previous = group[index - 1], current = group[index];
      if (current.price > previous.price) push('Unit price increased across repeat orders', `Unit price for ${current.order.product || 'the same item'} increased from ${previous.price} to ${current.price} across repeat purchase orders`, current.order.supplier, current.order.poId, { previousPurchaseOrder: previous.order.poId, currentPurchaseOrder: current.order.poId, previousUnitPrice: previous.price, currentUnitPrice: current.price, increasePerUnit: current.price - previous.price, currency: current.order.currency || previous.order.currency || null, previousOrderDate: previous.order.date, currentOrderDate: current.order.date }, 'orders', current.order);
    }
  }
  const invoicesById = new Map();
  for (const inv of invoices) {
    const id = key(inv.invoiceId);
    if (id) {
      const group = invoicesById.get(id) || [];
      group.push(inv); invoicesById.set(id, group);
    }
  }
  for (const [id, group] of invoicesById) {
    if (group.length < 2) continue;
    const contexts = new Map();
    for (const row of group) {
      const context = [key(row.supplierId || row.supplier), key(row.currency), num(row.amount)].join('|');
      const matches = contexts.get(context) || [];
      matches.push(row); contexts.set(context, matches);
    }
    for (const matches of contexts.values()) {
      if (matches.length < 2) continue;
      for (const match of matches) push('Duplicate invoice', `Invoice ${match.invoiceId} appears in ${matches.length} matching source rows`, match.supplier, match.poId, { invoiceId: match.invoiceId, matchingRows: matches.length, files: [...new Set(matches.map((r) => r._file))] }, 'invoices', match);
    }
  }
  const poGroups = new Map();
  for (const order of orders) {
    const id = key(order.poId);
    if (id) { const group = poGroups.get(id) || []; group.push(order); poGroups.set(id, group); }
  }
  for (const [id, group] of poGroups) {
    if (group.length > 1) {
      const signatures = new Set(group.map((r) => [key(r.supplierId || r.supplier), key(r.product), num(r.quantity), num(r.unitPrice)].join('|')));
      if (signatures.size === 1) for (const record of group) push('Duplicate purchase order', `Purchase order ${record.poId} has repeated matching records`, record.supplier, record.poId, { purchaseOrder: record.poId, matchingRows: group.length, files: [...new Set(group.map((r) => r._file))] }, 'orders', record);
    }
  }
  for (const invoice of invoices) {
    const candidates = ordersByPo.get(key(invoice.poId)) || [];
    const order = candidates.find((candidate) =>
      (!invoice.product || !candidate.product || key(invoice.product) === key(candidate.product))
      && (!invoice.supplierId || !candidate.supplierId || key(invoice.supplierId) === key(candidate.supplierId))
      && (!invoice.currency || !candidate.currency || key(invoice.currency) === key(candidate.currency))
    );
    const billedPrice = num(invoice.unitPrice), agreedPrice = num(order?.unitPrice), quantity = num(invoice.quantity);
    const poAmount = num(order?.total) ?? ((num(order?.quantity) ?? 0) * (num(order?.unitPrice) ?? 0));
    const invoiceAmount = num(invoice.amount);
    if (order && invoiceAmount !== null && poAmount > 0 && invoiceAmount > poAmount) push('Invoice amount exceeds purchase-order amount', `Invoice ${invoice.invoiceId || ''} exceeds the linked purchase-order amount`, invoice.supplier || order.supplier, invoice.poId, { invoiceId: invoice.invoiceId || null, purchaseOrder: order.poId, purchaseOrderAmount: poAmount, invoiceAmount, excessAmount: invoiceAmount - poAmount, currency: invoice.currency || order.currency || null }, 'invoices', invoice);
    if (order && billedPrice !== null && agreedPrice !== null && quantity !== null && billedPrice > agreedPrice) {
      const variance = billedPrice - agreedPrice;
      push('Invoice price above PO price', `Invoice ${invoice.invoiceId || ''} is priced above the linked purchase order`, invoice.supplier || order.supplier, invoice.poId, { invoiceId: invoice.invoiceId || null, purchaseOrderUnitPrice: agreedPrice, invoiceUnitPrice: billedPrice, variancePerUnit: variance, invoicedQuantity: quantity, potentialExposure: variance * quantity, currency: invoice.currency || order.currency || null }, 'invoices', invoice);
    }
  }
  const invoiceIds = new Set(invoices.map((r) => key(r.invoiceId)).filter(Boolean));
  const activePayments = payments.filter((p) => !/void|revers|fail|cancel|reject/i.test(String(p.status || '')));
  const paymentReferences = new Map();
  for (const payment of activePayments) {
    const reference = key(payment.paymentId);
    if (!reference) continue;
    const context = [reference, key(payment.supplierId || payment.supplier), key(payment.currency)].join('|');
    const group = paymentReferences.get(context) || [];
    group.push(payment); paymentReferences.set(context, group);
  }
  for (const group of paymentReferences.values()) {
    if (group.length > 1) for (const record of group) push('Duplicate payment reference', `Payment reference ${record.paymentId} appears in multiple active records`, record.supplier, record.poId, { paymentReference: record.paymentId, recordCount: group.length, amounts: group.map((p) => num(p.amount)).filter((v) => v !== null), currency: record.currency || null }, 'payments', record);
  }
  const invoiceTotals = new Map();
  for (const invoice of invoices) {
    const invoiceKey = key(invoice.invoiceId), amount = num(invoice.amount);
    if (!invoiceKey || amount === null) continue;
    const context = [invoiceKey, key(invoice.supplierId || invoice.supplier), key(invoice.currency)].join('|');
    const current = invoiceTotals.get(context) || { invoice, amount: 0, count: 0 };
    current.amount += amount; current.count += 1; invoiceTotals.set(context, current);
  }
  const paidTotals = new Map();
  for (const payment of activePayments) {
    const invoiceKey = key(payment.invoiceId), amount = num(payment.amount);
    if (!invoiceKey || amount === null || amount < 0) continue;
    const match = [...invoiceTotals.entries()].find(([context, item]) => {
      const [id, supplier, currency] = context.split('|');
      const invoice = item.invoice;
      if (item.count !== 1) return false;
      const paymentSupplier = payment.supplierId || payment.supplier;
      const invoiceSupplier = invoice.supplierId || invoice.supplier;
      const supplierComparable = Boolean(paymentSupplier) === Boolean(invoiceSupplier)
        && (!paymentSupplier || supplier === key(paymentSupplier));
      const currencyComparable = Boolean(payment.currency) === Boolean(invoice.currency)
        && (!payment.currency || currency === key(payment.currency));
      return id === invoiceKey && supplierComparable && currencyComparable;
    });
    if (match) paidTotals.set(match[0], (paidTotals.get(match[0]) || 0) + amount);
  }
  for (const [context, paid] of paidTotals) {
    const item = invoiceTotals.get(context);
    if (item && paid > item.amount) push('Invoice payment overage', `Payments exceed the recorded total for invoice ${item.invoice.invoiceId}`, item.invoice.supplier, item.invoice.poId, { invoiceId: item.invoice.invoiceId, invoiceAmount: item.amount, paidAmount: paid, overpayment: paid - item.amount, currency: item.invoice.currency || null }, 'payments', item.invoice);
  }
  for (const payment of payments) {
    const invoiceId = key(payment.invoiceId);
    if (invoiceId && !invoiceIds.has(invoiceId)) push('Payment without matching invoice', `Payment ${payment.paymentId || 'record'} has no matching invoice in the uploaded datasets`, payment.supplier, payment.poId, { paymentReference: payment.paymentId, invoiceReference: payment.invoiceId, amount: num(payment.amount), currency: payment.currency }, 'payments', payment);
  }

  for (const payment of activePayments) {
    const paymentDate = dateValue(payment.date), invoiceId = key(payment.invoiceId);
    if (!paymentDate || !invoiceId) continue;
    const matchingInvoices = invoices.filter((invoice) => key(invoice.invoiceId) === invoiceId
      && (!payment.supplierId || !invoice.supplierId || key(payment.supplierId) === key(invoice.supplierId))
      && (!payment.supplier || !invoice.supplier || key(payment.supplier) === key(invoice.supplier))
      && (!payment.currency || !invoice.currency || key(payment.currency) === key(invoice.currency)));
    for (const invoice of matchingInvoices) {
      const linkedPo = invoice.poId || payment.poId;
      const linkedReceipts = receiptsByPo.get(key(linkedPo)) || [];
      const receiptDates = linkedReceipts.map((receipt) => dateValue(receipt.date)).filter(Boolean);
      if (receiptDates.length) {
        const firstReceipt = new Date(Math.min(...receiptDates.map((date) => date.getTime())));
        if (paymentDate < firstReceipt) push('Payment made before goods receipt', `Payment ${payment.paymentId || ''} was recorded before goods receipt for purchase order ${linkedPo}`, payment.supplier || invoice.supplier, linkedPo, { paymentId: payment.paymentId || null, invoiceId: invoice.invoiceId, purchaseOrder: linkedPo, paymentDate: payment.date, firstReceiptDate: firstReceipt.toISOString().slice(0,10), paymentAmount: num(payment.amount), currency: payment.currency || invoice.currency || null }, 'payments', payment);
      }
      const dueDate = dateValue(invoice.dueDate);
      if (!dueDate || paymentDate <= dueDate) continue;
      const daysLate = Math.ceil((paymentDate - dueDate) / 86400000);
      push('Late payment', `Payment ${payment.paymentId || ''} for invoice ${invoice.invoiceId} was made ${daysLate} day(s) after its due date`, payment.supplier || invoice.supplier, invoice.poId || payment.poId, { invoiceId: invoice.invoiceId, paymentId: payment.paymentId || null, dueDate: invoice.dueDate, paymentDate: payment.date, daysLate, amount: num(payment.amount), currency: payment.currency || invoice.currency || null }, 'payments', payment);
    }
  }
  const invoiceQuantityGroups = new Map();
  for (const invoice of invoices) {
    const po = key(invoice.poId), product = key(invoice.product);
    if (!po || num(invoice.quantity) === null) continue;
    const groupKey = po + '|' + product;
    const group = invoiceQuantityGroups.get(groupKey) || [];
    group.push(invoice); invoiceQuantityGroups.set(groupKey, group);
  }
  for (const group of invoiceQuantityGroups.values()) {
    const invoice = group[0], po = key(invoice.poId), product = key(invoice.product);
    const matchingReceipts = receipts.filter((r) => key(r.poId) === po && (!product || !r.product || key(r.product) === product));
    if (!matchingReceipts.length) continue;
    const eligibleReceipts = matchingReceipts.filter((r) => !['rejected','poor','poor quality','failed','damaged','defective','unsatisfactory','not accepted'].includes(String(r.quality || '').trim().toLowerCase()));
    const quantityRows = eligibleReceipts.map((r) => num(r.accepted) ?? num(r.received)).filter((value) => value !== null && value >= 0);
    if (!quantityRows.length) continue;
    const accepted = quantityRows.reduce((sum, value) => sum + value, 0);
    const billed = group.reduce((sum, row) => sum + (num(row.quantity) ?? 0), 0);
    if (billed > accepted) push('Invoice quantity exceeds accepted receipts', `Invoice records for purchase order ${invoice.poId} bill more units than accepted receipts`, invoice.supplier, invoice.poId, { invoiceIds: group.map((row) => row.invoiceId).filter(Boolean), invoiceRows: group.map((row) => ({ file: row._file, row: row._sourceRow, invoiceId: row.invoiceId })), invoiceQuantity: billed, acceptedReceiptQuantity: accepted, difference: billed - accepted, receiptRows: eligibleReceipts.map((r) => ({ file: r._file, row: r._sourceRow })) }, 'invoices', invoice);
  }
  for (const receipt of receipts) {
    const status = String(receipt.quality || '').trim().toLowerCase();
    if (['rejected','poor','poor quality','failed','damaged','defective','unsatisfactory','not accepted'].includes(status)) {
      push('Rejected or poor-quality receipt', `Receipt ${receipt.receiptId || ''} is explicitly marked ${status}`, receipt.supplier || receipt.supplierId, receipt.poId, { receiptId: receipt.receiptId || null, qualityStatus: receipt.quality, acceptedQuantity: num(receipt.accepted), rejectedQuantity: num(receipt.rejected), sourceFile: receipt._file, sourceRow: receipt._sourceRow }, 'receipts', receipt);
    }
  }
  const returnGroups = new Map();
  for (const record of tables.returns || []) {
    const supplierId = key(record.supplierId), returnId = key(record.returnId);
    if (!supplierId || !returnId) continue;
    const group = returnGroups.get(supplierId) || [];
    if (!group.some((item) => key(item.returnId) === returnId)) group.push(record);
    returnGroups.set(supplierId, group);
  }
  for (const group of returnGroups.values()) {
    if (group.length >= 2) for (const record of group) push('Repeated supplier returns', `${group.length} distinct return records are linked to supplier ${record.supplier || record.supplierId}`, record.supplier || record.supplierId, record.returnId, { returnCount: group.length, returnIds: group.map((item) => item.returnId) }, 'returns', record);
  }
  for (const inventory of tables.inventory || []) {
    const stock = num(inventory.onHand), threshold = num(inventory.reorder), snapshot = dateValue(inventory.date);
    if (stock === null || threshold === null || !snapshot || stock < 0 || threshold < 0 || stock > threshold) continue;
    push('Inventory at or below reorder level', `Stock for ${inventory.product || inventory.productId || 'an item'} is at or below its reorder threshold`, inventory.supplier || inventory.product || inventory.productId, inventory.productId, { productId: inventory.productId || null, product: inventory.product || null, stockOnHand: stock, reorderLevel: threshold, shortfallToReorder: threshold - stock, asOfDate: inventory.date }, 'inventory', inventory);
  }
  const requisitionStatuses = new Map();
  for (const requisition of tables.requisitions || []) {
    const id = key(requisition.requisitionId), status = String(requisition.status || '').trim().toLowerCase();
    if (!id || !status) continue;
    const statuses = requisitionStatuses.get(id) || new Set();
    statuses.add(status); requisitionStatuses.set(id, statuses);
  }
  for (const order of orders) {
    const id = key(order.requisitionId), statuses = requisitionStatuses.get(id);
    if (!id || !statuses || statuses.size !== 1) continue;
    const status = [...statuses][0];
    if (['rejected','declined','denied'].includes(status)) push('Purchase against rejected requisition', `Purchase order ${order.poId || ''} references a requisition explicitly marked ${status}`, order.supplier, order.poId, { requisitionId: order.requisitionId, requisitionStatus: status }, 'orders', order);
  }
  const validBudgets = (tables.budgets || []).filter((budget) => {
    const start = dateValue(budget.start), end = dateValue(budget.end), amount = num(budget.amount);
    return start && end && end >= start && amount !== null && amount >= 0
      && ['approved','active','authorised','authorized'].includes(String(budget.status || '').trim().toLowerCase())
      && Boolean(String(budget.currency || '').trim());
  });
  const orderCommitments = orders.filter((order) => {
    const date = dateValue(order.date), currency = key(order.currency);
    const amount = num(order.total) ?? ((num(order.quantity) ?? null) !== null && (num(order.unitPrice) ?? null) !== null ? num(order.quantity) * num(order.unitPrice) : null);
    return date && currency && amount !== null && amount >= 0 && !['cancelled','canceled','void','voided','rejected'].includes(String(order.status || '').trim().toLowerCase());
  });
  const ambiguousBudget = new Set();
  for (let left = 0; left < validBudgets.length; left += 1) {
    const id = key(validBudgets[left].budgetId);
    if (!id) continue;
    for (let right = left + 1; right < validBudgets.length; right += 1) {
      if (key(validBudgets[right].budgetId) === id) {
        ambiguousBudget.add(left);
        ambiguousBudget.add(right);
      }
    }
  }
  for (let left = 0; left < validBudgets.length; left += 1) {
    const first = validBudgets[left], firstStart = dateValue(first.start), firstEnd = dateValue(first.end);
    for (let right = left + 1; right < validBudgets.length; right += 1) {
      const second = validBudgets[right], secondStart = dateValue(second.start), secondEnd = dateValue(second.end);
      if (key(first.currency) !== key(second.currency) || firstStart > secondEnd || secondStart > firstEnd) continue;
      const scopes = ['department','category','branchId'];
      const conflict = scopes.some((field) => first[field] && second[field] && key(first[field]) !== key(second[field]));
      if (!conflict) { ambiguousBudget.add(left); ambiguousBudget.add(right); }
    }
  }
  for (let index = 0; index < validBudgets.length; index += 1) {
    if (ambiguousBudget.has(index)) continue;
    const budget = validBudgets[index], start = dateValue(budget.start), end = dateValue(budget.end);
    let commitments = orderCommitments.filter((order) => {
      const date = dateValue(order.date);
      return date >= start && date <= end && key(order.currency) === key(budget.currency);
    });
    let scopeMissing = false;
    for (const field of ['department','category','branchId']) {
      if (!budget[field]) continue;
      if (!commitments.length || !Object.hasOwn(commitments[0], field)) { scopeMissing = true; break; }
      commitments = commitments.filter((order) => key(order[field]) === key(budget[field]));
    }
    if (scopeMissing || !commitments.length) continue;
    const ids = commitments.map((order) => key(order.poId)).filter(Boolean);
    if (ids.length && new Set(ids).size !== ids.length) continue;
    const committed = commitments.reduce((sum, order) => sum + (num(order.total) ?? ((num(order.quantity) ?? 0) * (num(order.unitPrice) ?? 0))), 0);
    const overrun = committed - num(budget.amount);
    if (overrun > 0) for (const order of commitments) push('Purchase commitments exceed approved budget', `Approved budget ${budget.budgetId || ''} is exceeded by dated purchase-order commitments`, order.supplier, budget.budgetId, { budgetId: budget.budgetId || null, budgetAmount: num(budget.amount), committedAmount: committed, overrunAmount: overrun, currency: budget.currency, periodStart: budget.start, periodEnd: budget.end, commitmentBasis: 'Purchase-order commitments, not paid expenditure' }, 'orders', order);
  }
  for (const order of orders) {
    if (!order.contractId) continue;
    const contract = contracts.find((r) => key(r.contractId) === key(order.contractId));
    if (!contract) continue;
    const orderDate = dateValue(order.date), start = dateValue(contract.start), end = dateValue(contract.end);
    if (end && orderDate && orderDate > end) push('Purchase against expired contract', `Purchase order ${order.poId || ''} is dated after the linked contract expiry`, order.supplier || contract.supplier, order.poId, { contractId: order.contractId, orderDate: order.date, contractEndDate: contract.end }, 'orders', order);
    const poPrice = num(order.unitPrice), contractPrice = num(contract.unitPrice);
    const contractDateComparable = (!start && !end) || (Boolean(orderDate) && (!start || orderDate >= start) && (!end || orderDate <= end));
    if (poPrice !== null && contractPrice !== null && poPrice > contractPrice && contractDateComparable) push('Contract price variance', `Purchase order ${order.poId || ''} exceeds its linked contract unit price`, order.supplier || contract.supplier, order.poId, { purchaseOrderUnitPrice: poPrice, contractUnitPrice: contractPrice, variancePerUnit: poPrice - contractPrice, contractId: order.contractId }, 'orders', order);
  }
  const supplierStatus = new Map(suppliers.map((r) => [key(r.supplierId || r.supplier), r.status]));
  for (const order of orders) {
    const status = supplierStatus.get(key(order.supplierId || order.supplier));
    if (status && /suspend|inactive|blocked|blacklist|unapproved|not approved|reject|declined|denied/i.test(String(status))) push('Purchase from non-approved supplier', `Purchase order ${order.poId || ''} is linked to supplier status ${status}`, order.supplier, order.poId, { supplierStatus: status, supplierId: order.supplierId }, 'orders', order);
  }
  const supplierTotals = new Map();
  for (const order of orders) {
    const supplier = order.supplier || order.supplierId || 'Unspecified supplier';
    const currency = order.currency || 'Currency not supplied';
    const supplierKey = supplier + '|' + currency;
    const item = supplierTotals.get(supplierKey) || { supplier, records: 0, value: 0, potentialExposure: 0, currency, flags: 0 };
    item.records += 1;
    item.value += num(order.total) ?? ((num(order.quantity) ?? 0) * (num(order.unitPrice) ?? 0));
    supplierTotals.set(supplierKey, item);
  }
  const exposureByInvoice = new Map();
  for (const item of findings) {
    for (const record of item.evidenceRecords) {
      const evidence = record.evidence || {};
      const amount = Math.max(0, num(evidence.potentialExposure) ?? num(evidence.overpayment) ?? 0);
      if (!amount) continue;
      const invoiceKey = key(evidence.invoiceId || record.reference || item.category);
      const previous = exposureByInvoice.get(invoiceKey);
      if (!previous || amount > previous.amount) exposureByInvoice.set(invoiceKey, { amount, supplier: record.supplier, currency: evidence.currency || null });
    }
  }
  for (const item of exposureByInvoice.values()) {
    const supplierKey = item.supplier + '|' + (item.currency || 'Currency not supplied');
    const matchingSuppliers = [...supplierTotals.values()].filter((candidate) => candidate.supplier === item.supplier);
    const supplier = supplierTotals.get(supplierKey) || (matchingSuppliers.length === 1 ? matchingSuppliers[0] : null);
    if (supplier) supplier.potentialExposure += item.amount;
  }
  for (const item of supplierTotals.values()) {
    item.flags = findings.filter((finding) => (finding.supplierNames || [finding.supplier]).includes(item.supplier)).length;
    item.risk = item.flags ? 'Review needed' : 'No flags detected';
  }
  if (!tables.orders) warnings.push('Purchase-order dataset is missing. Upload the orders file to enable cross-dataset reconciliation.');
  if (tables.invoices && !tables.receipts) warnings.push('Goods-receipt dataset is missing; invoice quantity matching was not run.');
  if (tables.invoices && !tables.payments) warnings.push('Payment dataset is missing; payment reconciliation was not run.');
  if (tables.orders && !tables.suppliers) warnings.push('Supplier master is missing; supplier approval checks were not run.');
  const uniquePurchaseOrders = new Set(orders.map((row) => key(row.poId)).filter(Boolean));
  const affectedPurchaseOrders = new Set();
  for (const item of findings) for (const record of item.evidenceRecords) {
    const po = key(record.purchaseOrder || record.evidence?.purchaseOrder || record.evidence?.poId || record.reference);
    if (po && uniquePurchaseOrders.has(po)) affectedPurchaseOrders.add(po);
  }
  const relationMetrics = (sourceRows, sourceKey, targetRows, targetKey) => {
    const targetKeys = new Set(targetRows.map((row) => key(row[targetKey])).filter(Boolean));
    const identified = sourceRows.filter((row) => key(row[sourceKey]));
    const linked = identified.filter((row) => targetKeys.has(key(row[sourceKey])));
    return { sourceRows: sourceRows.length, identifiedRows: identified.length, linkedRows: linked.length, unmatchedIdentifiedRows: identified.length - linked.length, distinctLinkedKeys: new Set(linked.map((row) => key(row[sourceKey]))).size };
  };
  const reconciliation = {
    uniquePurchaseOrders: uniquePurchaseOrders.size,
    sourceRows: totalRows,
    relationships: {
      receiptsToOrders: relationMetrics(receipts, 'poId', orders, 'poId'),
      invoicesToOrders: relationMetrics(invoices, 'poId', orders, 'poId'),
      approvalsToOrders: relationMetrics(tables.approvals || [], 'poId', orders, 'poId'),
      paymentsToInvoices: relationMetrics(payments, 'invoiceId', invoices, 'invoiceId'),
      requisitionsToOrders: relationMetrics(orders, 'requisitionId', tables.requisitions || [], 'requisitionId')
    },
    note: 'Relationship metrics count rows with explicit mapped identifiers; missing identifiers are excluded from unmatched-identified counts.'
  };
  const orderValuesByPo = new Map();
  for (const order of orders) {
    const poKey = key(order.poId);
    if (!poKey) continue;
    const seen = orderValuesByPo.get(poKey) || { explicitTotal: null, lineAmount: 0, lines: new Set() };
    const explicitTotal = num(order.total);
    if (explicitTotal !== null && Number.isFinite(explicitTotal)) {
      // PO-level totals can be repeated on every item row; count that total once per PO.
      if (seen.explicitTotal === null) seen.explicitTotal = explicitTotal;
      else if (seen.explicitTotal !== explicitTotal) seen.explicitTotal = null;
    } else {
      const quantity = num(order.quantity), unitPrice = num(order.unitPrice);
      if (quantity !== null && unitPrice !== null) {
        const lineSignature = [key(order.product), quantity, unitPrice].join('|');
        if (!seen.lines.has(lineSignature)) {
          seen.lineAmount += quantity * unitPrice;
          seen.lines.add(lineSignature);
        }
      }
    }
    orderValuesByPo.set(poKey, seen);
  }
  const affectedOrderValue = [...affectedPurchaseOrders].reduce((sum, poKey) => {
    const value = orderValuesByPo.get(poKey);
    return sum + (value?.explicitTotal ?? value?.lineAmount ?? 0);
  }, 0);
  const orderValues = [...orderValuesByPo.values()];
  const knownOrderValues = orderValues.filter((value) => value.explicitTotal !== null || value.lineAmount > 0);
  const totalOrderValue = knownOrderValues.reduce((sum, value) => sum + (value.explicitTotal ?? value.lineAmount), 0);
  const currencies = [...new Set([...orders, ...invoices, ...payments].map((r) => String(r.currency || '').trim()).filter(Boolean))].sort();
  const totalExposure = [...exposureByInvoice.values()].reduce((sum, item) => sum + item.amount, 0);
  if (currencies.length > 1 && totalExposure > 0) warnings.push('Potential exposure is not consolidated because the uploaded records contain multiple currencies.');
  const currencySummaries = {};
  if (options.includeCurrencySummaries !== false && currencies.length > 0) {
    for (const currency of currencies) {
      const currencyFiles = Object.entries(tables).map(([dataset, rows]) => ({
        name: dataset + '-' + currency,
        dataset,
        records: rows.filter((row) => {
          const rowCurrency = String(row.currency || '').trim();
          if (rowCurrency) return rowCurrency === currency;
          return !['orders', 'invoices', 'payments', 'budgets'].includes(dataset);
        }).map((row) => Object.fromEntries(
          Object.entries(DATASETS[dataset].aliases)
            .filter(([field]) => row[field] !== undefined)
            .map(([field, aliases]) => [aliases[0], row[field]])
        ))
      })).filter((file) => file.records.length);
      if (currencyFiles.length) {
        const scoped = analyseProcurementDatasets(currencyFiles, { includeCurrencySummaries: false });
        currencySummaries[currency] = scoped.summary;
      }
    }
  }
  return {
    sourceName: files.map((f) => f.name).join(', '), analysedAt: new Date().toISOString(),
    rowCount: totalRows, datasetCount: datasetSummary.length, datasets: datasetSummary,
    canonicalTables: Object.fromEntries(Object.entries(tables).map(([type, rows]) => [type, rows])),
    mappings, findings, suppliers: [...supplierTotals.values()], warnings,
    summary: { reconciliation, totalOrders: uniquePurchaseOrders.size, ordersWithFinding: affectedPurchaseOrders.size, totalOrderValue: currencies.length > 1 || !knownOrderValues.length ? null : totalOrderValue, purchaseOrdersWithValue: knownOrderValues.length, affectedOrderValue: currencies.length > 1 ? null : affectedOrderValue, ordersWithoutFinding: Math.max(0, uniquePurchaseOrders.size - affectedPurchaseOrders.size), findings: findings.length, affectedRecords: findings.reduce((sum, item) => sum + item.affectedRecords, 0), highRisk: findings.filter((f) => f.severity === 'High').length, suppliers: new Set([...supplierTotals.values()].map((item) => item.supplier)).size, potentialExposure: currencies.length > 1 ? null : totalExposure, currency: currencies.length === 1 ? currencies[0] : currencies.length > 1 ? 'Multiple currencies' : null, currencies, currencySummaries, datasets: datasetSummary.length, rows: totalRows },
    disclaimer: 'These are evidence-based indicators for human review, not confirmed losses or proof of misconduct. Missing or ambiguous source relationships are not treated as clean evidence.'
  };
}
