const HEADER_ALIASES = {
  supplier: ['supplier','supplier_name','vendor','vendor_name','payee'],
  po: ['po','po_number','purchase_order','purchase_order_id','po_id','order_id'],
  ordered: ['quantity_ordered','ordered_quantity','po_quantity','order_quantity','quantity','qty_ordered'],
  received: ['quantity_received','received_quantity','grn_quantity','delivered_quantity','qty_received'],
  unitPrice: ['unit_price','invoice_unit_price','price_per_unit','rate','unit_cost'],
  invoicePrice: ['invoice_price','invoice_unit_price','invoiced_unit_price','billed_unit_price'],
  currency: ['currency','currency_code'],
  invoice: ['invoice_number','invoice_id','invoice_no'],
  date: ['date','invoice_date','order_date','delivery_date']
};

const normalise = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s\-/]+/g, '_').replace(/[^a-z0-9_]/g, '');
const numeric = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = String(value ?? '').replace(/[,$₦€£\s]/g, '').replace(/\((.*)\)/, '-$1');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};
const fieldFor = (headers, aliases) => headers.find((header) => aliases.includes(normalise(header))) || null;

export function normaliseRecords(records) {
  if (!Array.isArray(records) || !records.length) throw new Error('The file contains no data rows.');
  const clean = records.filter((row) => row && typeof row === 'object' && !Array.isArray(row));
  if (!clean.length) throw new Error('The file must contain rows of named fields.');
  const headers = [...new Set(clean.flatMap((row) => Object.keys(row)))];
  const fields = Object.fromEntries(Object.entries(HEADER_ALIASES).map(([key, aliases]) => [key, fieldFor(headers, aliases)]));
  return { rows: clean, headers, fields };
}

export function analyseProcurementRecords(records, sourceName = 'Uploaded file') {
  const { rows, headers, fields } = normaliseRecords(records);
  const findings = [];
  const supplierMap = new Map();
  const warnings = [];
  const hasDelivery = Boolean(fields.ordered && fields.received);
  const hasPrice = Boolean(fields.unitPrice && fields.invoicePrice);
  if (!hasDelivery) warnings.push('Delivery variance checks were not run: provide ordered and received quantity columns.');
  if (!hasPrice) warnings.push('Price variance checks were not run: provide unit price and invoice price columns.');
  rows.forEach((row, index) => {
    const supplier = String(fields.supplier ? row[fields.supplier] ?? 'Unspecified supplier' : 'Unspecified supplier').trim() || 'Unspecified supplier';
    const po = String(fields.po ? row[fields.po] ?? `Row ${index + 2}` : `Row ${index + 2}`);
    const currency = String(fields.currency ? row[fields.currency] ?? '' : '');
    const ordered = fields.ordered ? numeric(row[fields.ordered]) : null;
    const received = fields.received ? numeric(row[fields.received]) : null;
    const unitPrice = fields.unitPrice ? numeric(row[fields.unitPrice]) : null;
    const invoicePrice = fields.invoicePrice ? numeric(row[fields.invoicePrice]) : null;
    const supplierStats = supplierMap.get(supplier) || { supplier, records: 0, deliveryFlags: 0, priceFlags: 0, potentialExposure: 0, currency };
    supplierStats.records += 1;
    if (hasDelivery && ordered !== null && received !== null && ordered >= 0 && received >= 0 && received < ordered) {
      const shortfall = ordered - received;
      const exposure = unitPrice !== null && unitPrice >= 0 ? shortfall * unitPrice : null;
      findings.push({ id: `DEL-${index + 1}`, category: 'Short delivery', title: `Received quantity below order for ${po}`, supplier, reference: po, severity: shortfall / Math.max(ordered, 1) >= 0.2 ? 'High' : 'Medium', evidence: { ordered, received, shortfall, unitPrice, potentialExposure: exposure, currency }, sourceRow: index + 2, status: 'Needs verification' });
      supplierStats.deliveryFlags += 1;
      if (exposure !== null) supplierStats.potentialExposure += exposure;
    }
    if (hasPrice && unitPrice !== null && invoicePrice !== null && unitPrice >= 0 && invoicePrice > unitPrice) {
      const delta = invoicePrice - unitPrice;
      findings.push({ id: `PRICE-${index + 1}`, category: 'Price variance', title: `Invoice unit price exceeds reference price for ${po}`, supplier, reference: po, severity: delta / Math.max(unitPrice, 1) >= 0.1 ? 'High' : 'Medium', evidence: { referenceUnitPrice: unitPrice, invoiceUnitPrice: invoicePrice, variancePerUnit: delta, currency }, sourceRow: index + 2, status: 'Needs verification' });
      supplierStats.priceFlags += 1;
    }
    supplierMap.set(supplier, supplierStats);
  });
  const suppliers = [...supplierMap.values()].map((item) => ({ ...item, risk: item.deliveryFlags + item.priceFlags >= 3 ? 'High' : item.deliveryFlags + item.priceFlags ? 'Medium' : 'No flags detected' }));
  const potentialExposure = findings.reduce((total, item) => total + (item.category === 'Short delivery' ? item.evidence.potentialExposure || 0 : 0), 0);
  return {
    sourceName, analysedAt: new Date().toISOString(), rowCount: rows.length, headers,
    mappedFields: fields, findings, suppliers, warnings,
    summary: { findings: findings.length, highRisk: findings.filter((item) => item.severity === 'High').length, suppliers: suppliers.length, potentialExposure, currency: [...new Set(suppliers.map((item) => item.currency).filter(Boolean))].join(', ') || null },
    disclaimer: 'These are automated indicators for review, not confirmed losses or proof of misconduct. Validate each item against signed purchase orders, invoices, delivery records and approved price schedules.'
  };
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const input = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(cell); if (row.some((value) => value.trim())) rows.push(row);
      row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  row.push(cell); if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV must include a header row and at least one data row.');
  const headers = rows.shift().map((value) => value.trim());
  if (headers.some((value) => !value)) throw new Error('Every CSV column must have a header.');
  return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
}

export function parseJsonRecords(text) {
  let parsed;
  try { parsed = JSON.parse(String(text ?? '')); } catch { throw new Error('The JSON file is not valid JSON.'); }
  const records = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : Array.isArray(parsed?.data) ? parsed.data : null;
  if (!records) throw new Error('JSON must be an array of records, or an object containing a records or data array.');
  return records;
}
