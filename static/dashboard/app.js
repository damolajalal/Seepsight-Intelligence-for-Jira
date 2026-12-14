import { view, invoke, rovo } from '@forge/bridge';
import { unzipSync } from 'fflate';
import { parseCsv, parseJsonRecords } from './procurement-analysis.mjs';
import { analyseProcurementDatasets, classifyProcurementDataset } from './multi-dataset-analysis.mjs';
import { getRelatedRecords } from './workflow-links.mjs';
import { filterRecords, getVisibleRecordCount } from './table-utils.mjs';

const title = document.getElementById('page-title');
const toast = document.getElementById('toast');
const projectChip = document.getElementById('project-chip');
const connectionLabel = document.getElementById('connection-label');
const refreshButton = document.getElementById('refresh');
const rovoButton = document.getElementById('ask-rovo');
rovoButton?.addEventListener('click', async () => {
  rovoButton.disabled = true;
  try {
    const enabled = await rovo.isEnabled();
    if (!enabled) throw new Error('Rovo is not enabled for this Jira workspace.');
    const projectContext = await invoke('getProjectContext');
    const projectKey = String(projectContext?.projectKey || '').trim();
    const projectInstruction = projectKey ? ` The current Jira project key is ${projectKey}; pass projectKey: ${projectKey} to every Seepsight action.` : ' Retrieve the current Jira project key from the Jira context before calling any Seepsight action; never guess it.';
    const prompt = (currentAnalysis
      ? 'Review the latest saved Seepsight procurement analysis in this Jira project. Summarise the highest-priority evidence-based findings, missing data and recommended verification steps.'
      : 'Help me begin a procurement review in this Jira project. Explain how to upload the procurement datasets and what evidence you can review once analysis is saved.') + projectInstruction;
    await rovo.open({ type: 'forge', agentName: 'Seepsight Procurement', agentKey: 'seepsight-procurement-agent', prompt });
  } catch (error) {
    notify(error?.message || 'Could not open the Seepsight Rovo agent.');
  } finally {
    rovoButton.disabled = false;
  }
});
const secondaryView = document.getElementById('secondary-view');
const overviewNodes = [...document.querySelectorAll('.metrics,.content-grid,.table-panel')];
let dialogOpener = null;
let dialogFallbackFocus = null;
let workspaceData = { mode: 'preview', linked: false, stale: false, findings: [], analysisTables: {}, analysisContext: {}, syncedAt: null, companyName: null, hasSnapshot: false };
const labels = { overview: 'Overview', analysis: 'Analyse data', investigations: 'Investigations', findings: 'Findings', suppliers: 'Suppliers', actions: 'Actions' };
let currentAnalysis = null;
let activeWorkspace = 'demo';

const workspaceSwitch = document.getElementById('workspace-switch');
workspaceSwitch?.addEventListener('change', () => {
  if (workspaceSwitch.value === 'company' && !currentAnalysis) { workspaceSwitch.value = 'demo'; notify('Upload and validate a company dataset before switching to Company workspace.'); return; }
  activeWorkspace = workspaceSwitch.value;
  const activeView = document.querySelector('.nav-item.active')?.dataset.view || 'overview';
  setView(activeView);
  notify(activeWorkspace === 'company' ? 'Company workspace active. Demo records are excluded.' : 'Demo workspace active. Company data remains saved separately.');
});

const demoRows = {
  investigations: [
    ['INV-024','Delivery quantity mismatch','Northstar Supplies','High','In review'],
    ['INV-023','Unit price variance','Greenfield Trading','Medium','Action needed'],
    ['INV-021','Approval cycle delay','Westline Partners','High','Open'],
    ['INV-019','Supplier concentration review','Kano Industrial','Medium','Monitoring']
  ],
  findings: [
    ['FND-108','Delivered quantity below purchase order','Delivery variance','High','Evidence review'],
    ['FND-106','Unit price increased across repeat orders','Price movement','Medium','Needs validation'],
    ['FND-102','Approval took longer than target','Process delay','Medium','Open']
  ],
  suppliers: [
    ['SUP-014','Northstar Supplies','4','High exposure','Under review'],
    ['SUP-011','Greenfield Trading','2','Medium exposure','Monitoring'],
    ['SUP-008','Westline Partners','3','High exposure','Action open']
  ],
  actions: [
    ['ACT-032','Confirm delivery note and received quantity','Procurement team','Today','Open'],
    ['ACT-029','Validate supplier price schedule','Finance reviewer','Tomorrow','Open'],
    ['ACT-025','Attach approval trail to investigation','Project lead','Overdue','Open']
  ]
};

function liveRowsForView(viewName) {
  if (workspaceData.mode !== 'live' || !workspaceData.hasSnapshot) return [];
  if (viewName === 'findings') return workspaceData.findings.map((finding) => [String(finding.finding_id || 'Finding'), String(finding.finding_type || 'Procurement finding'), String(finding.affected_orders ?? finding.affected_records ?? 1), Array.isArray(finding.supplier_names) ? finding.supplier_names.join(', ') : String(finding.entity || 'Entity not specified'), String(finding.severity || 'Not rated'), 'Awaiting review']);
  if (viewName === 'suppliers') {
    const counts = new Map();
    workspaceData.findings.forEach((finding) => (Array.isArray(finding.supplier_names) ? finding.supplier_names : []).forEach((name) => { if (typeof name === 'string' && name.trim()) counts.set(name, (counts.get(name) || 0) + 1); }));
    return [...counts.entries()].map(([name, count]) => [name, name, String(count), 'See findings', 'Review needed']);
  }
  return [];
}

function appendLiveAnalysisTables(container) {
  Object.entries(workspaceData.analysisTables || {}).forEach(([name, rows]) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const section = document.createElement('section'); section.className = 'panel table-panel live-analysis-table';
    const heading = document.createElement('h3'); heading.textContent = name.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    const caption = document.createElement('p'); caption.className = 'view-note'; caption.textContent = (workspaceData.analysisTableTotals?.[name] ?? rows.length) + ' persisted source row(s) · showing ' + rows.length;
    const wrap = document.createElement('div'); wrap.className = 'table-wrap';
    const table = document.createElement('table');
    const columns = [...new Set(rows.slice(0, 20).flatMap((row) => row && typeof row === 'object' ? Object.keys(row) : []))].slice(0, 8);
    if (!columns.length) return;
    const thead = document.createElement('thead'); const headRow = document.createElement('tr');
    columns.forEach((column) => { const th = document.createElement('th'); th.textContent = column.replaceAll('_', ' ').toUpperCase(); headRow.append(th); });
    thead.append(headRow); table.append(thead);
    const tbody = document.createElement('tbody');
    rows.slice(0, 100).forEach((row) => {
      const tr = document.createElement('tr');
      columns.forEach((column) => {
        const td = document.createElement('td'); const value = row?.[column];
        td.textContent = value === null || value === undefined ? '—' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(tbody); wrap.append(table); section.append(heading, caption, wrap); container.append(section);
    const total = Number(workspaceData.analysisTableTotals?.[name] ?? rows.length);
    if (rows.length < total) { const more = document.createElement('button'); more.type = 'button'; more.className = 'upload-submit'; more.textContent = 'Load more ' + name.replaceAll('_', ' '); more.addEventListener('click', async () => { more.disabled = true; more.textContent = 'Loading…'; try { const page = await invoke('getProcurementDatasetPage', { dataset: name, offset: rows.length, limit: 100 }); if (page?.error) throw new Error(page.error); workspaceData.analysisTables[name] = rows.concat(page?.rows || []); currentAnalysis.analysisTables = workspaceData.analysisTables; renderCompanyOverview(); } catch (error) { more.disabled = false; more.textContent = 'Retry loading rows'; notify(error?.message || 'Could not load more source rows.'); } }); container.append(more); }
  });
}

function renderLiveOverview() {
  secondaryView.replaceChildren();
  const head = document.createElement('div'); head.className = 'panel-head';
  const group = document.createElement('div');
  const eyebrow = document.createElement('span'); eyebrow.className = 'eyebrow'; eyebrow.textContent = 'LIVE DATA · VERIFIED WORKSPACE';
  const heading = document.createElement('h2'); heading.textContent = workspaceData.companyName || 'Latest Seepsight analysis';
  group.append(eyebrow, heading); head.append(group); secondaryView.append(head);
  const summary = document.createElement('p'); summary.className = 'view-note';
  summary.textContent = workspaceData.hasSnapshot ? 'Analysis ' + (workspaceData.analysisId || 'latest') + ' · ' + workspaceData.findings.length + ' live finding(s) · Synced ' + (workspaceData.syncedAt ? new Date(workspaceData.syncedAt).toLocaleString() : 'time unavailable') + '.' : 'Your Jira account is linked, but Seepsight has not synced a completed analysis yet.';
  secondaryView.append(summary);
  const counts = Object.entries(workspaceData.analysisTables || {}).filter(([, rows]) => Array.isArray(rows) && rows.length).map(([name, rows]) => name.replaceAll('_', ' ') + ': ' + rows.length + ' rows');
  if (counts.length) { const list = document.createElement('p'); list.className = 'view-note'; list.textContent = 'Supporting analysis tables received: ' + counts.join(' · ') + '.'; secondaryView.append(list); }
  appendLiveAnalysisTables(secondaryView);
}

async function loadCompanySourceTables(analysis) {
  const descriptors = analysis?.sourceTables && typeof analysis.sourceTables === 'object' ? analysis.sourceTables : {};
  const tables = {};
  const totals = {};
  const warnings = [];
  for (const dataset of Object.keys(descriptors)) {
    try {
      const page = await invoke('getProcurementDatasetPage', { dataset, offset: 0, limit: 100 });
      if (page?.error) throw new Error(page.error);
      tables[dataset] = Array.isArray(page?.rows) ? page.rows : [];
      totals[dataset] = Number(page?.total || 0);
    } catch (error) {
      tables[dataset] = [];
      totals[dataset] = Number(descriptors[dataset]?.total || descriptors[dataset]?.count || 0);
      warnings.push({ dataset, message: error?.message || 'Dataset page could not be loaded.' });
    }
  }
  analysis.analysisTables = tables;
  analysis.analysisTableTotals = totals;
  analysis.sourceTableLoadWarnings = warnings;
  return analysis;
}

function renderCompanyOverview() {
  secondaryView.replaceChildren();
  const analysis = currentAnalysis;
  if (analysis?.analysisTables) { workspaceData.analysisTables = analysis.analysisTables; workspaceData.analysisTableTotals = analysis.analysisTableTotals || {}; }
  const head = document.createElement('div'); head.className = 'panel-head';
  const group = document.createElement('div');
  const eyebrow = document.createElement('span'); eyebrow.className = 'eyebrow'; eyebrow.textContent = 'COMPANY WORKSPACE · UPLOADED DATA';
  const heading = document.createElement('h2'); heading.textContent = 'Company procurement overview';
  group.append(eyebrow, heading); head.append(group); secondaryView.append(head);
  if (!analysis) {
    const empty = document.createElement('p'); empty.className = 'view-note'; empty.textContent = 'No company dataset has been activated in this Jira project. Upload and validate your procurement datasets to begin.'; secondaryView.append(empty); return;
  }
  const meta = document.createElement('p'); meta.className = 'view-note';
  meta.textContent = `${analysis.datasetCount || analysis.datasets?.length || 0} uploaded datasets · ${Number(analysis.rowCount || 0).toLocaleString()} source rows · Analysed ${analysis.analysedAt ? new Date(analysis.analysedAt).toLocaleString() : 'date unavailable'}.`;
  secondaryView.append(meta);
  const summary = analysis.summary || {};
  const exposure = summary.potentialExposure == null ? 'Not available' : `${summary.currency || ''} ${Number(summary.potentialExposure).toLocaleString()}`.trim();
  const metrics = document.createElement('div'); metrics.className = 'analysis-metrics';
  const totalOrders = summary.totalOrders ?? summary.reconciliation?.uniquePurchaseOrders;
  const ordersWithFinding = summary.ordersWithFinding;
  const ordersWithoutFinding = summary.ordersWithoutFinding;
  const cards = [
    ['Orders reviewed', totalOrders == null ? 'Not available' : Number(totalOrders).toLocaleString()],
    ['Orders with finding', ordersWithFinding == null ? 'Not available' : Number(ordersWithFinding).toLocaleString()],
    ['Orders without finding', ordersWithoutFinding == null ? 'Not available' : Number(ordersWithoutFinding).toLocaleString()],
    ['Issue categories', Number(summary.findings ?? analysis.findingCount ?? analysis.findings?.length ?? 0).toLocaleString()],
    ['Affected records', Number(summary.affectedRecords ?? 0).toLocaleString()],
    ['High-risk categories', Number(summary.highRisk ?? 0).toLocaleString()],
    ['Potential exposure', exposure],
    ['Suppliers identified', Number(summary.suppliers ?? analysis.suppliers?.length ?? 0).toLocaleString()]
  ];
  cards.forEach(([labelText, value]) => { const card = document.createElement('article'); card.className = 'analysis-metric'; const label = document.createElement('span'); label.textContent = labelText; const strong = document.createElement('b'); strong.textContent = value; card.append(label, strong); metrics.append(card); });
  secondaryView.append(metrics);
  const datasets = document.createElement('p'); datasets.className = 'view-note';
  datasets.textContent = 'Active company data source: ' + (analysis.datasets || []).map((item) => `${item.label || item.type} (${Number(item.rows || 0).toLocaleString()} rows)`).join(' · ');
  secondaryView.append(datasets);
  const relationshipNote = document.createElement('p'); relationshipNote.className = 'analysis-caveat';
  relationshipNote.textContent = 'Order totals count distinct purchase-order IDs. Each purchase order is counted once in “Orders with finding”, even when multiple findings reference the same order. Orders without explicit purchase-order links are not counted as affected.';
  secondaryView.append(relationshipNote);
  if (analysis.warnings?.length) { const warnings = document.createElement('ul'); warnings.className = 'analysis-warnings'; analysis.warnings.forEach((message) => { const item = document.createElement('li'); item.textContent = message; warnings.append(item); }); secondaryView.append(warnings); }
  const findingsTitle = document.createElement('h3'); findingsTitle.textContent = 'Latest procurement findings'; secondaryView.append(findingsTitle);
  (analysis.findings || []).slice(0, 8).forEach((finding) => { const item = document.createElement('article'); item.className = 'finding-card'; const title = document.createElement('b'); title.textContent = finding.category || finding.title || 'Procurement indicator'; const detail = document.createElement('p'); detail.textContent = `${Number(finding.affectedRecords || 1).toLocaleString()} affected records · ${finding.severity || 'Unrated'}`; item.append(title, detail); secondaryView.append(item); });
  const sourceTitle = document.createElement('h3'); sourceTitle.textContent = 'Persisted source datasets'; secondaryView.append(sourceTitle);
  (analysis.sourceTableLoadWarnings || []).forEach((warning) => {
    const notice = document.createElement('p');
    notice.className = 'view-note';
    notice.setAttribute('role', 'status');
    notice.textContent = 'Could not load source dataset "' + warning.dataset + '". The rest of the Company workspace remains available. ' + warning.message;
    secondaryView.append(notice);
  });
  appendLiveAnalysisTables(secondaryView);
}

function getLiveFinding(reference) {
  return workspaceData.findings.find((finding) => String(finding.finding_id || 'Finding') === String(reference));
}

function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(window.__toastTimer);
  window.__toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

function renderTable(viewName) {
  const isLive = workspaceData.mode === 'live';
  const hasLocalAnalysis = Boolean(currentAnalysis);
  const localRows = viewName === 'findings' ? (currentAnalysis?.findings || []).map((finding) => [String(finding.id || 'Finding'), String(finding.category || finding.title || 'Procurement indicator'), String(finding.affectedRecords || finding.evidenceRecordCount || 1), (finding.supplierNames || [finding.supplier]).join(', '), String(finding.severity || 'Review'), String(finding.status || 'Needs verification')]) : viewName === 'suppliers' ? (currentAnalysis?.suppliers || []).map((supplier, index) => [String(index + 1), String(supplier.supplier || 'Unspecified supplier'), String(supplier.flags ?? ((supplier.deliveryFlags || 0) + (supplier.priceFlags || 0))), String(supplier.currency || '') + ' ' + Number(supplier.potentialExposure || 0).toLocaleString(), String(supplier.risk || 'Review')]) : null;
  const rows = activeWorkspace === 'company' ? (localRows || []) : isLive ? liveRowsForView(viewName) : (demoRows[viewName] || []);
  const headings = {
    investigations: ['REFERENCE','INVESTIGATION','SUPPLIER','RISK','STATUS'],
    findings: ['REFERENCE','ISSUE CATEGORY','AFFECTED RECORDS','SUPPLIERS','RISK','STATUS'],
    suppliers: ['REFERENCE','SUPPLIER','OPEN ITEMS','EXPOSURE','STATUS'],
    actions: ['REFERENCE','ACTION','OWNER','DUE','STATUS']
  }[viewName];
  secondaryView.replaceChildren();
  const panelHead = document.createElement('div');
  panelHead.className = 'panel-head';
  const headingGroup = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = activeWorkspace === 'company' ? 'COMPANY WORKSPACE · UPLOADED DATA' : isLive ? (workspaceData.stale ? 'LAST SYNCED LIVE DATA · REFRESH UNAVAILABLE' : 'LIVE DATA · VERIFIED WORKSPACE') : 'PREVIEW DATA · NOT LIVE';
  const heading = document.createElement('h2');
  heading.textContent = labels[viewName];
  headingGroup.append(eyebrow, heading);
  if (hasLocalAnalysis && localRows) { const note = document.createElement('p'); note.className = 'view-note'; note.textContent = 'Showing findings from your latest multi-dataset analysis saved in this Jira project.'; headingGroup.append(note); }
  const tools = document.createElement('div');
  tools.className = 'table-tools';
  const searchInput = document.createElement('input');
  searchInput.className = 'table-search';
  searchInput.type = 'search';
  searchInput.setAttribute('aria-label', `Filter ${labels[viewName]}`);
  searchInput.placeholder = 'Filter records…';
  const resultCountNode = document.createElement('span');
  resultCountNode.className = 'result-count';
  resultCountNode.setAttribute('aria-live', 'polite');
  resultCountNode.textContent = `${rows.length} records`;
  tools.append(searchInput, resultCountNode);
  panelHead.append(headingGroup, tools);

  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';
  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  [...headings, ...(viewName === 'actions' ? ['UPDATE'] : []), 'DETAILS'].forEach((label) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    headerRow.append(th);
  });
  thead.append(headerRow);
  const tbody = document.createElement('tbody');
  rows.forEach((row, index) => {
    const tr = document.createElement('tr');
    row.forEach((cell, cellIndex) => {
      const td = document.createElement('td');
      if (cellIndex === 3 && viewName !== 'actions') {
        const risk = document.createElement('span');
        risk.className = String(cell).toLowerCase().includes('high') ? 'risk-high' : 'risk-medium';
        risk.textContent = cell;
        td.append(risk);
      } else {
        td.textContent = cell;
      }
      tr.append(td);
    });
    if (viewName === 'actions') {
      const updateCell = document.createElement('td');
      const completeButton = document.createElement('button');
      completeButton.className = 'row-action';
      completeButton.type = 'button';
      completeButton.dataset.complete = String(index);
      completeButton.textContent = 'Mark complete';
      updateCell.append(completeButton);
      tr.append(updateCell);
    }
    const detailCell = document.createElement('td');
    const detailButton = document.createElement('button');
    detailButton.className = 'detail-action';
    detailButton.type = 'button';
    detailButton.dataset.detail = String(index);
    detailButton.setAttribute('aria-label', `View details for ${row[0]}`);
    detailButton.textContent = 'View';
    detailCell.append(detailButton);
    tr.append(detailCell);
    tbody.append(tr);
  });
  table.append(thead, tbody);
  wrap.append(table);
  const emptyState = document.createElement('p');
  emptyState.className = 'empty-state';
  emptyState.hidden = rows.length > 0;
  emptyState.setAttribute('role', 'status');
  emptyState.textContent = activeWorkspace === 'company' ? `No ${labels[viewName].toLowerCase()} records have been created or ingested for this company workspace yet.` : isLive ? `No ${labels[viewName].toLowerCase()} records are included in the latest completed Seepsight analysis.` : 'No matching sample records.';
  const note = document.createElement('p');
  note.className = 'view-note';
  note.textContent = activeWorkspace === 'company' ? 'Showing company-workspace records only. Demo records are kept separate and are not used as fallback data.' : isLive ? (workspaceData.hasSnapshot ? `Live data from ${workspaceData.companyName || 'your linked workspace'} · Analysis ${workspaceData.analysisId || 'latest'} · Synced ${workspaceData.syncedAt ? new Date(workspaceData.syncedAt).toLocaleString() : 'time unavailable'}.` : 'Your Jira account is linked, but no completed Seepsight analysis has been synced yet.') : 'These sample records demonstrate the intended workflow. They are illustrative only and are not company findings.';
  secondaryView.append(panelHead, wrap, emptyState, note);
  if (viewName === 'findings' && hasLocalAnalysis && (currentAnalysis.findingCount || 0) > (currentAnalysis.findings || []).length) {
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'upload-submit'; more.textContent = `Load more findings (${currentAnalysis.findings.length} of ${currentAnalysis.findingCount})`;
    more.addEventListener('click', async () => {
      more.disabled = true; more.textContent = 'Loading findings…';
      try {
        const page = await invoke('getProcurementAnalysisPage', { offset: currentAnalysis.findings.length, limit: 100 });
        if (page?.error) throw new Error(page.error);
        currentAnalysis.findings.push(...(page?.findings || []));
        renderTable('findings');
      } catch (error) {
        more.disabled = false; more.textContent = 'Retry loading findings';
        notify(error?.message || 'Could not load additional findings.');
      }
    });
    secondaryView.append(more);
  }
  const tableRows = [...secondaryView.querySelectorAll('tbody tr')];
  const resultCount = resultCountNode;
  searchInput.addEventListener('input', () => {
    const filtered = filterRecords(rows, searchInput.value);
    filtered.forEach(({ index, matches }) => {
      tableRows[index].hidden = !matches;
    });
    const visible = getVisibleRecordCount(filtered);
    resultCount.textContent = `${visible} of ${rows.length} records`;
    emptyState.hidden = visible !== 0;
  });
  secondaryView.querySelectorAll('[data-detail]').forEach((button) => {
    button.addEventListener('click', () => openRecordDetails(viewName, rows[Number(button.dataset.detail)]));
  });
  secondaryView.querySelectorAll('[data-complete]').forEach((button) => {
    button.addEventListener('click', () => {
      const row = button.closest('tr');
      const status = document.createElement('span');
      status.className = 'status';
      status.textContent = 'Completed locally';
      row.lastElementChild.previousElementSibling.replaceChildren(status);
      button.remove();
      notify('Sample action marked complete in this preview only.');
    });
  });
}

async function loadFindingEvidence(finding, listNode, statusNode, offset = 0) {
  const loadButton = listNode.querySelector('[data-load-evidence]');
  if (loadButton) { loadButton.disabled = true; loadButton.textContent = 'Loading…'; }
  try {
    let result;
    try {
      result = await invoke('getProcurementFindingEvidence', { findingId: finding.id, offset, limit: 50 });
    } catch (error) {
      // Local multi-dataset analysis already carries its supporting rows. Use them
      // when the remote evidence resolver is unavailable (for example, preview mode).
      if (!Array.isArray(finding.evidenceRecords)) throw error;
    }
    if ((!result || result.error) && !Array.isArray(finding.evidenceRecords)) {
      throw new Error(result?.error || 'Evidence could not be loaded.');
    }
    if (!result || result.error) {
      const records = finding.evidenceRecords || [];
      result = { records: records.slice(offset, offset + 50), total: records.length };
    }
    (result.records || []).forEach((record, index) => {
      const card = document.createElement('section'); card.className = 'related-record';
      const heading = document.createElement('b'); heading.textContent = `${offset + index + 1}. ${record.reference || record.title || 'Affected transaction'}`;
      const meta = document.createElement('small'); meta.textContent = `${record.supplier || 'Supplier not supplied'} · ${record.sourceDataset || 'Source dataset unavailable'} · ${record.sourceFile || 'Source file unavailable'} · Row ${record.sourceRow ?? 'not recorded'}`;
      card.append(heading, meta);
      Object.entries(record.evidence || {}).forEach(([label, value]) => {
        if (value === null || value === undefined) return;
        const line = document.createElement('p');
        const formatted = Array.isArray(value) ? value.map((item) => typeof item === 'object' ? Object.entries(item).map(([key, val]) => key + ': ' + val).join(', ') : String(item)).join('; ') : typeof value === 'object' ? Object.entries(value).map(([key, val]) => key + ': ' + val).join('; ') : String(value);
        line.textContent = `${label.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase())}: ${formatted}`;
        card.append(line);
      });
      listNode.append(card);
    });
    const loaded = offset + (result.records || []).length;
    statusNode.textContent = `Showing ${loaded.toLocaleString()} of ${Number(result.total || 0).toLocaleString()} supporting records.`;
    const more = listNode.querySelector('[data-load-evidence]');
    if (more) more.remove();
    if (loaded < Number(result.total || 0)) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'detail-action'; button.dataset.loadEvidence = 'true';
      button.textContent = 'Load more evidence';
      button.addEventListener('click', () => loadFindingEvidence(finding, listNode, statusNode, loaded));
      listNode.append(button);
    }
  } catch (error) {
    statusNode.textContent = error.message || 'Supporting evidence could not be loaded.';
    const more = listNode.querySelector('[data-load-evidence]');
    if (more) { more.disabled = false; more.textContent = 'Retry loading evidence'; }
    else {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'detail-action'; button.textContent = 'Retry loading evidence';
      button.addEventListener('click', () => loadFindingEvidence(finding, listNode, statusNode, offset)); listNode.append(button);
    }
  }
}

function openRecordDetails(viewName, record) {
  if (!record) return;
  if (currentAnalysis && viewName === 'findings') {
    const finding = currentAnalysis.findings.find((item) => String(item.id) === String(record[0]));
    if (!finding) return;
    const dialog = document.getElementById('record-dialog');
    if (!dialog.open) { dialogOpener = document.activeElement; dialogFallbackFocus = document.querySelector('.nav-item[aria-current="page"]'); }
    document.getElementById('record-dialog-title').textContent = String(finding.title || finding.category);
    document.getElementById('record-dialog-reference').textContent = String(finding.id) + ' · JIRA-NATIVE FINDING';
    document.getElementById('record-dialog-summary').textContent = 'Evidence-based indicator for human review. This is not a confirmed loss or proof of misconduct.';
    const detailNode = document.getElementById('record-dialog-fields');
    detailNode.replaceChildren();
    const fields = [['Issue category', finding.category], ['Severity', finding.severity], ['Affected records', finding.affectedRecords || finding.evidenceRecords?.length || 1], ['Suppliers', (finding.supplierNames || [finding.supplier]).join(', ')], ['Review status', finding.status]];
    fields.filter(([, value]) => value !== undefined && value !== null && value !== '').forEach(([label, value]) => {
      const item = document.createElement('div'); item.className = 'record-field';
      const key = document.createElement('span'); key.textContent = label;
      const detail = document.createElement('b'); detail.textContent = String(value);
      item.append(key, detail); detailNode.append(item);
    });
    const evidenceHeading = document.createElement('h3'); evidenceHeading.textContent = 'Supporting records'; detailNode.append(evidenceHeading);
    const evidenceList = document.createElement('div'); evidenceList.id = 'finding-evidence-records'; detailNode.append(evidenceList);
    const evidenceStatus = document.createElement('p'); evidenceStatus.className = 'record-dialog-note'; evidenceStatus.textContent = 'Loading source records…'; detailNode.append(evidenceStatus);
    loadFindingEvidence(finding, evidenceList, evidenceStatus, 0);
    document.getElementById('record-dialog-related').replaceChildren();
    document.getElementById('record-dialog-related-section').hidden = true;
    if (!dialog.open) dialog.showModal(); else document.getElementById('record-dialog-title').focus();
    return;
  }
  if (workspaceData.mode === 'live') {
    const finding = getLiveFinding(record[0]);
    const dialog = document.getElementById('record-dialog');
    if (!dialog.open) { dialogOpener = document.activeElement; dialogFallbackFocus = document.querySelector('.nav-item[aria-current="page"]'); }
    document.getElementById('record-dialog-title').textContent = String(finding?.finding_type || record[1]);
    document.getElementById('record-dialog-reference').textContent = String(finding?.finding_id || record[0]) + ' · LIVE FINDING';
    document.getElementById('record-dialog-summary').textContent = String(finding?.evidence || 'No evidence narrative was included with this finding. Review the supporting analysis tables and source records before making a decision.');
    const detailNode = document.getElementById('record-dialog-fields');
    detailNode.replaceChildren();
    const fields = [['Entity', finding?.entity], ['Severity', finding?.severity], ['Affected orders', finding?.affected_orders], ['Potential exposure', finding?.leakage], ['Currency', finding?.currency], ['Orders held', finding?.orders_held], ['Supplier names', Array.isArray(finding?.supplier_names) ? finding.supplier_names.join(', ') : null], ['Purchase orders', Array.isArray(finding?.po_ids) ? finding.po_ids.join(', ') : null], ['First seen', finding?.first_seen], ['Last seen', finding?.last_seen]];
    fields.filter(([, value]) => value !== undefined && value !== null && value !== '').forEach(([label, value]) => {
      const item = document.createElement('div'); item.className = 'record-field';
      const key = document.createElement('span'); key.textContent = label;
      const detail = document.createElement('b'); detail.textContent = String(value);
      item.append(key, detail); detailNode.append(item);
    });
    Object.entries(workspaceData.analysisTables || {}).filter(([, value]) => Array.isArray(value) && value.length).forEach(([name, value]) => {
      const item = document.createElement('div'); item.className = 'record-field';
      const key = document.createElement('span'); key.textContent = 'Supporting table';
      const detail = document.createElement('b'); detail.textContent = name.replaceAll('_', ' ') + ': ' + value.length + ' rows';
      item.append(key, detail); detailNode.append(item);
    });
    document.getElementById('record-dialog-related').replaceChildren();
    document.getElementById('record-dialog-related-section').hidden = true;
    if (!dialog.open) dialog.showModal(); else document.getElementById('record-dialog-title').focus();
    return;
  }
  const dialog = document.getElementById('record-dialog');
  if (!dialog.open) {
    dialogOpener = document.activeElement;
    dialogFallbackFocus = document.querySelector('.nav-item[aria-current="page"]');
  }
  const titleNode = document.getElementById('record-dialog-title');
  const referenceNode = document.getElementById('record-dialog-reference');
  const summaryNode = document.getElementById('record-dialog-summary');
  const detailNode = document.getElementById('record-dialog-fields');
  const relatedNode = document.getElementById('record-dialog-related');
  const descriptions = {
    investigations: ['Investigation', 'Supplier', 'Risk level', 'Current status'],
    findings: ['Finding', 'Category', 'Risk level', 'Review status'],
    suppliers: ['Supplier', 'Open items', 'Exposure', 'Review status'],
    actions: ['Action', 'Owner', 'Due date', 'Current status']
  };
  const fields = descriptions[viewName] || [];
  titleNode.textContent = record[1];
  referenceNode.textContent = record[0] + ' · SAMPLE RECORD';
  summaryNode.textContent = viewName === 'findings'
    ? 'This sample finding needs supporting source documents and reviewer validation before it can be treated as confirmed.'
    : viewName === 'actions'
      ? 'This sample follow-up is shown to demonstrate ownership and due-date tracking. Changes in this preview are not sent to Jira.'
      : 'This sample record demonstrates how procurement context and review status can be presented alongside Jira work.';
  detailNode.replaceChildren();
  fields.forEach((label, index) => {
    const item = document.createElement('div');
    item.className = 'record-field';
    const key = document.createElement('span');
    key.textContent = label;
    const value = document.createElement('b');
    value.textContent = record[index + 1] || '—';
    item.append(key, value);
    detailNode.append(item);
  });

  const deliveryScenario = {
    investigations: {
      'INV-024': [
        ['Quantity on purchase order', '1,000 units'],
        ['Quantity recorded as received', '800 units'],
        ['Unmatched quantity', '200 units'],
        ['Illustrative unit price', '₦24,000'],
        ['Illustrative exposure calculation', '200 × ₦24,000 = ₦4,800,000'],
        ['Purchase order source reference', 'SAMPLE-PO-0142'],
        ['Delivery confirmation reference', 'SAMPLE-DN-8821'],
        ['Goods received note reference', 'SAMPLE-GRN-4418']
      ]
    },
    findings: {
      'FND-108': [
        ['Purchase order quantity', '1,000 units'],
        ['Receiving record quantity', '800 units'],
        ['Quantity variance', '200 units'],
        ['Illustrative exposure', '₦4,800,000'],
        ['Purchase order source reference', 'SAMPLE-PO-0142'],
        ['Delivery confirmation reference', 'SAMPLE-DN-8821'],
        ['Goods received note reference', 'SAMPLE-GRN-4418']
      ]
    },
    actions: {
      'ACT-032': [
        ['Linked investigation', 'INV-024'],
        ['Linked finding', 'FND-108'],
        ['Accountable owner', 'Procurement team'],
        ['Required next step', 'Reconcile the 1,000-unit purchase order against the 800-unit delivery and goods-received records.'],
        ['Evidence to confirm', 'SAMPLE-PO-0142 · SAMPLE-DN-8821 · SAMPLE-GRN-4418'],
        ['Closure condition', 'Obtain signed source documents and confirm whether any approved partial delivery, adjustment, or quality hold explains the 200-unit variance.'],
        ['Preview status', 'Open · sample workflow only']
      ]
    }
  };
  const scenarioFields = deliveryScenario[viewName]?.[record[0]] || [];
  scenarioFields.forEach(([label, value]) => {
    const item = document.createElement('div');
    item.className = 'record-field';
    const key = document.createElement('span');
    key.textContent = label;
    const detail = document.createElement('b');
    detail.textContent = value;
    item.append(key, detail);
    detailNode.append(item);
  });
  if (scenarioFields.length) {
    const note = document.createElement('p');
    note.className = 'view-note';
    note.textContent = 'Illustrative scenario only. The quantity and exposure must be verified against the signed purchase order, delivery confirmation, goods-received note, and applicable price before a finding is confirmed.';
    detailNode.append(note);
  }

  relatedNode.replaceChildren();
  const relatedRecords = activeWorkspace === 'demo' ? getRelatedRecords(viewName, record[0], demoRows) : [];
  relatedRecords.forEach((related) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'related-record';
    button.dataset.relatedView = related.view;
    button.dataset.relatedReference = related.reference;
    const relation = document.createElement('span');
    relation.textContent = related.relationship;
    const name = document.createElement('b');
    name.textContent = related.title;
    const ref = document.createElement('small');
    ref.textContent = related.reference;
    button.append(relation, name, ref);
    relatedNode.append(button);
  });
  const relatedSection = document.getElementById('record-dialog-related-section');
  relatedSection.hidden = relatedRecords.length === 0;
  if (!dialog.open) dialog.showModal();
  else titleNode.focus();
}

function setView(nextView) {
  if (!labels[nextView]) return;
  title.textContent = labels[nextView];
  document.querySelectorAll('.nav-item').forEach((button) => {
    const isCurrent = button.dataset.view === nextView;
    button.classList.toggle('active', isCurrent);
    if (isCurrent) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const isOverview = nextView === 'overview';
  const liveOverview = isOverview && workspaceData.mode === 'live';
  const companyOverview = isOverview && activeWorkspace === 'company';
  overviewNodes.forEach((node) => { node.hidden = !isOverview || ((liveOverview || companyOverview) && node !== secondaryView); });
  secondaryView.hidden = !(!isOverview || liveOverview || companyOverview);
  if (companyOverview) renderCompanyOverview();
  else if (liveOverview) renderLiveOverview();
  else if (nextView === 'analysis') renderUploadView();
  else if (!isOverview) renderTable(nextView);
}

const sidebar = document.querySelector('.sidebar');
const menuToggle = document.getElementById('menu-toggle');
function closeMobileNavigation() {
  sidebar.classList.remove('mobile-nav-open');
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', 'Open navigation');
  menuToggle.querySelector('.menu-toggle-label').textContent = 'Menu';
}
menuToggle.addEventListener('click', () => {
  const isOpen = sidebar.classList.toggle('mobile-nav-open');
  menuToggle.setAttribute('aria-expanded', String(isOpen));
  menuToggle.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  menuToggle.querySelector('.menu-toggle-label').textContent = isOpen ? 'Close' : 'Menu';
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar.classList.contains('mobile-nav-open')) {
    closeMobileNavigation();
    menuToggle.focus();
  }
});
document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    setView(button.dataset.view);
    closeMobileNavigation();
  });
});

const recordDialog = document.getElementById('record-dialog');
recordDialog.addEventListener('close', () => {
  if (!recordDialog.open) {
    const focusTarget = dialogOpener?.isConnected ? dialogOpener : dialogFallbackFocus;
    focusTarget?.focus();
    dialogOpener = null;
    dialogFallbackFocus = null;
  }
});
document.getElementById('record-dialog-close').addEventListener('click', () => {
  recordDialog.close();
});

document.getElementById('record-dialog-related').addEventListener('click', (event) => {
  const button = event.target.closest('[data-related-view]');
  if (!button) return;
  const nextView = button.dataset.relatedView;
  const reference = button.dataset.relatedReference;
  const record = demoRows[nextView]?.find((candidate) => candidate[0] === reference);
  if (!record) return;
  setView(nextView);
  dialogFallbackFocus = document.querySelector(`.nav-item[data-view="${nextView}"]`);
  openRecordDetails(nextView, record);
});

refreshButton.addEventListener('click', async () => {
  if (refreshButton.disabled) return;
  refreshButton.disabled = true;
  refreshButton.setAttribute('aria-busy', 'true');
  try {
    const refreshed = await loadContext();
    notify(refreshed
      ? (workspaceData.mode === 'live' ? 'Live Seepsight workspace data refreshed.' : 'Jira context refreshed. Dashboard remains in preview mode.')
      : 'Could not refresh Jira context. Reopen this app inside Jira and try again.');
  } finally {
    refreshButton.disabled = false;
    refreshButton.removeAttribute('aria-busy');
  }
});

async function loadContext() {
  connectionLabel.textContent = 'Checking Jira connection…';
  connectionLabel.dataset.state = 'checking';
  try {
    const health = await invoke('getHealth');
    if (health?.status !== 'scaffold') throw new Error('Forge resolver unavailable');
    const context = await view.getContext();
    const projectKey = context?.extension?.project?.key;
    if (projectKey) projectChip.textContent = `Jira project · ${projectKey}`;
    const project = await invoke('getProjectContext');
    if (project?.projectKey) projectChip.textContent = `Jira project · ${project.projectKey}`;
    const saved = await invoke('getProcurementAnalysis');
    currentAnalysis = saved?.analysis || null;
    if (currentAnalysis?.sourceTables) await loadCompanySourceTables(currentAnalysis);
    activeWorkspace = currentAnalysis ? 'company' : 'demo';
    const workspaceSwitch = document.getElementById('workspace-switch');
    if (workspaceSwitch) { workspaceSwitch.value = activeWorkspace; workspaceSwitch.querySelector('option[value="company"]')?.toggleAttribute('disabled', !currentAnalysis); }
    setView(document.querySelector('.nav-item.active')?.dataset.view || 'overview');
    connectionLabel.textContent = 'Jira connected · Native analysis';
    connectionLabel.dataset.state = 'connected';
    const notice = document.querySelector('.notice');
    if (notice) notice.textContent = 'Jira-native workspace · Procurement files are analysed in this app. External Hub sync is paused.';
    if (currentAnalysis) notify('Your latest saved procurement analysis is ready.');
    return true;
  } catch {
    connectionLabel.textContent = 'Jira connection unavailable';
    connectionLabel.dataset.state = 'warning';
    return false;
  }
}

function parseXlsx(arrayBuffer) {
  const files = unzipSync(new Uint8Array(arrayBuffer));
  const read = (path) => {
    const bytes = files[path];
    return bytes ? new TextDecoder().decode(bytes) : null;
  };
  const parseXml = (source, label) => {
    if (!source) throw new Error(`The Excel workbook is missing ${label}.`);
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error(`The Excel workbook contains invalid ${label} XML.`);
    return xml;
  };
  const workbook = parseXml(read('xl/workbook.xml'), 'workbook');
  const firstSheet = workbook.getElementsByTagNameNS('*', 'sheet')[0];
  if (!firstSheet) throw new Error('The Excel workbook does not contain a worksheet.');
  const relationshipId = firstSheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const relationships = parseXml(read('xl/_rels/workbook.xml.rels'), 'worksheet relationship');
  const relation = [...relationships.getElementsByTagNameNS('*', 'Relationship')].find((item) => item.getAttribute('Id') === relationshipId);
  if (!relation) throw new Error('The first worksheet could not be located.');
  const target = relation.getAttribute('Target') || '';
  const sheetPath = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = parseXml(read(sheetPath), 'worksheet');
  const sharedSource = read('xl/sharedStrings.xml');
  const sharedStrings = sharedSource ? [...parseXml(sharedSource, 'shared strings').getElementsByTagNameNS('*', 'si')].map((item) => [...item.getElementsByTagNameNS('*', 't')].map((node) => node.textContent || '').join('')) : [];
  const matrix = [];
  const columnIndex = (reference) => {
    const letters = String(reference || '').match(/^[A-Z]+/i)?.[0] || 'A';
    return [...letters.toUpperCase()].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  };
  [...sheet.getElementsByTagNameNS('*', 'row')].forEach((rowNode) => {
    const row = [];
    [...rowNode.getElementsByTagNameNS('*', 'c')].forEach((cell) => {
      const index = columnIndex(cell.getAttribute('r'));
      const type = cell.getAttribute('t');
      let value = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
      if (type === 's') value = sharedStrings[Number(value)] ?? '';
      else if (type === 'inlineStr') value = [...cell.getElementsByTagNameNS('*', 't')].map((node) => node.textContent || '').join('');
      else if (type === 'b') value = value === '1';
      row[index] = value;
    });
    matrix.push(row);
  });
  const headers = (matrix.shift() || []).map((value) => String(value ?? '').trim());
  if (!headers.length || headers.some((value) => !value)) throw new Error('The first Excel row must contain column headers.');
  return matrix.filter((row) => row.some((value) => value !== undefined && value !== '')).map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
}

function renderUploadView() {
  secondaryView.replaceChildren();
  const heading = document.createElement('div'); heading.className = 'panel-head';
  const group = document.createElement('div');
  const eyebrow = document.createElement('span'); eyebrow.className = 'eyebrow'; eyebrow.textContent = 'JIRA-NATIVE PROCUREMENT ANALYSIS';
  const h2 = document.createElement('h2'); h2.textContent = 'Upload procurement datasets';
  group.append(eyebrow,h2); heading.append(group); secondaryView.append(heading);
  const intro = document.createElement('p'); intro.className = 'view-note';
  intro.textContent = 'Upload related procurement CSV, Excel (.xlsx), or JSON files together. Each file remains a separate dataset and is correlated using purchase-order, invoice, supplier and product references.';
  secondaryView.append(intro);
  const form = document.createElement('form'); form.className = 'upload-form';
  const label = document.createElement('label'); label.htmlFor = 'procurement-files'; label.textContent = 'Procurement datasets (select multiple files)';
  const input = document.createElement('input'); input.id = 'procurement-files'; input.type = 'file'; input.multiple = true;
  input.accept = '.csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const help = document.createElement('small'); help.textContent = 'Up to 12 files · 5 MB per file · 20 MB combined · 100,000 rows combined · Excel uses the first worksheet.';
  const fileList = document.createElement('div'); fileList.className = 'dataset-file-list';
  const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'upload-submit'; submit.textContent = 'Analyse all datasets';
  const status = document.createElement('p'); status.id = 'analysis-status'; status.className = 'view-note'; status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  form.append(label,input,help,fileList,submit,status); secondaryView.append(form);
  const resultHost = document.createElement('div'); resultHost.id = 'analysis-results'; secondaryView.append(resultHost);
  if (currentAnalysis) renderAnalysisResults(resultHost,currentAnalysis);
  const types = [
    ['orders','Purchase orders'],['receipts','Goods receipts'],['invoices','Supplier invoices'],
    ['approvals','Approvals'],['suppliers','Supplier master'],['products','Products / items'],
    ['inventory','Inventory / stock'],['payments','Payments'],['requisitions','Purchase requisitions'],
    ['contracts','Contracts'],['quotations','Quotations / bids'],['returns','Supplier returns'],
    ['branches','Branches / locations'],['price_amendments','PO price amendments'],['budgets','Approved budgets'],
    ['market_prices','Market prices']
  ];
  let prepared = [];
  const parseFile = async (file) => {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === 'csv') return parseCsv(await file.text());
    if (extension === 'json') return parseJsonRecords(await file.text());
    if (extension === 'xlsx') return parseXlsx(await file.arrayBuffer());
    throw new Error('Choose CSV, Excel (.xlsx), or JSON files.');
  };
  input.addEventListener('change', async () => {
    prepared = []; fileList.replaceChildren(); status.textContent = '';
    const files = [...(input.files || [])];
    if (files.length > 12) { status.textContent = 'Select no more than 12 files at a time.'; input.value = ''; return; }
    const totalBytes = files.reduce((sum,file)=>sum+file.size,0);
    if (files.some(file=>file.size>5*1024*1024) || totalBytes>20*1024*1024) {
      status.textContent = 'Each file must be 5 MB or less and the combined upload must not exceed 20 MB.'; input.value = ''; return;
    }
    try {
      for (const file of files) {
        const records = await parseFile(file);
        if (!Array.isArray(records) || !records.length) throw new Error(file.name + ' contains no data rows.');
        if (records.length > 20000) throw new Error(file.name + ' exceeds the 20,000-row per-file limit.');
        const detected = classifyProcurementDataset(file.name, records);
        prepared.push({ file, records, detected });
        const row = document.createElement('div'); row.className = 'dataset-file-row';
        const name = document.createElement('span'); name.textContent = file.name + ' · ' + records.length.toLocaleString() + ' rows';
        const select = document.createElement('select'); select.setAttribute('aria-label','Dataset type for ' + file.name);
        const auto = document.createElement('option'); auto.value = ''; auto.textContent = detected ? 'Auto-detected: ' + (types.find(item=>item[0]===detected)?.[1] || detected) : 'Choose dataset type'; select.append(auto);
        types.forEach(([value,text])=>{const option=document.createElement('option');option.value=value;option.textContent=text;if(value===detected)option.selected=true;select.append(option);});
        row.append(name,select); fileList.append(row);
        prepared[prepared.length-1].select = select;
      }
      status.textContent = files.length + ' dataset(s) ready. Confirm any dataset type that was not recognised automatically.';
    } catch(error) { prepared=[]; fileList.replaceChildren(); status.textContent=error?.message||'One or more files could not be read.'; }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!prepared.length) { status.textContent = 'Select your procurement files first.'; return; }
    const files = prepared.map(item=>({name:item.file.name,records:item.records,dataset:item.select.value||item.detected}));
    if (files.some(item=>!item.dataset)) { status.textContent='Choose a dataset type for every file that could not be identified.'; return; }
    const totalRows = files.reduce((sum,item)=>sum+item.records.length,0);
    if (totalRows>100000) { status.textContent='The combined upload exceeds 100,000 rows.'; return; }
    submit.disabled=true;submit.textContent='Analysing…';status.textContent='Mapping datasets and reconciling their shared references…';
    try {
      const analysis=analyseProcurementDatasets(files);
      const canonicalTables = analysis.canonicalTables || {};
      const sourceUploadId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const sourceTableDescriptors = {};
      for (const [dataset, rows] of Object.entries(canonicalTables)) {
        if (!/^[a-z_]{1,40}$/.test(dataset) || !Array.isArray(rows)) throw new Error('Mapped source table is invalid.');
        const chunks = [];
        let batch = [];
        let batchSize = 2;
        for (const row of rows) {
          const rowSize = JSON.stringify(row).length + 1;
          if (rowSize > 120000) throw new Error(`A row in ${dataset} is too large to upload safely.`);
          if (batch.length && batchSize + rowSize > 120000) {
            chunks.push(batch);
            batch = [];
            batchSize = 2;
          }
          batch.push(row);
          batchSize += rowSize;
        }
        if (batch.length) chunks.push(batch);
        let rowStart = 0;
        sourceTableDescriptors[dataset] = [];
        for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
          const chunk = chunks[chunkIndex];
          status.textContent = `Saving source table ${dataset} · chunk ${chunkIndex + 1}/${chunks.length}…`;
          const chunkSaved = await invoke('saveProcurementSourceChunk', {
            uploadId: sourceUploadId, dataset, chunkIndex, rows: chunk
          });
          if (!chunkSaved?.success) throw new Error(chunkSaved?.error || `Could not save source table ${dataset}.`);
          sourceTableDescriptors[dataset].push({ index: chunkIndex, start: rowStart, count: chunk.length });
          rowStart += chunk.length;
        }
      }
      const { canonicalTables: _sourceTables, ...analysisSummary } = analysis;
      const saved=await invoke('saveProcurementAnalysis',{analysis: analysisSummary, sourceUploadId, sourceTableDescriptors});
      if(!saved?.success)throw new Error(saved?.error||'The analysis could not be saved to this Jira project.');
      currentAnalysis={...(saved.analysis||analysis),findings:analysis.findings,findingCount:analysis.findings.length};
      await loadCompanySourceTables(currentAnalysis);
      activeWorkspace = 'company';
      const workspaceSwitch = document.getElementById('workspace-switch');
      if (workspaceSwitch) { workspaceSwitch.value = 'company'; workspaceSwitch.querySelector('option[value="company"]')?.removeAttribute('disabled'); }
      status.textContent='Analysis complete · '+analysis.datasetCount+' datasets · '+analysis.rowCount.toLocaleString()+' rows reviewed.';
      renderAnalysisResults(resultHost,currentAnalysis);
      notify('Multi-dataset procurement analysis saved to this Jira project.');
    } catch(error) { status.textContent=error?.message||'The datasets could not be analysed.'; }
    finally {submit.disabled=false;submit.textContent='Analyse all datasets';}
  });
}

function renderAnalysisResults(host,analysis) {
  host.replaceChildren();
  const summary = document.createElement('section'); summary.className = 'analysis-summary';
  const heading = document.createElement('h3'); heading.textContent = 'Analysis results';
  const meta = document.createElement('p'); meta.className = 'view-note'; meta.textContent = `${analysis.sourceName} · ${analysis.rowCount} rows · ${new Date(analysis.analysedAt).toLocaleString()}`;
  summary.append(heading,meta);
  const metrics = document.createElement('div'); metrics.className = 'analysis-metrics';
  const exposureLabel = analysis.summary.potentialExposure == null ? (analysis.summary.currency === 'Multiple currencies' ? 'Not consolidated' : 'Not available') : (analysis.summary.currency ? analysis.summary.currency+' '+Number(analysis.summary.potentialExposure).toLocaleString() : Number(analysis.summary.potentialExposure).toLocaleString());
  const values = [['Orders reviewed',analysis.summary.totalOrders ?? analysis.summary.reconciliation?.uniquePurchaseOrders ?? 'Not available'],['Orders with finding',analysis.summary.ordersWithFinding ?? 'Not available'],['Orders without finding',analysis.summary.ordersWithoutFinding ?? 'Not available'],['Issue categories',analysis.summary.findings],['Affected records',analysis.summary.affectedRecords ?? analysis.findings.reduce((sum,item)=>sum+(item.affectedRecords || 1),0)],['High-risk categories',analysis.summary.highRisk],['Potential exposure',exposureLabel]];
  const reconciliation = analysis.summary.reconciliation;
  if (reconciliation) {
    values.push(['Unique purchase orders',reconciliation.uniquePurchaseOrders]);
    const links = reconciliation.relationships || {};
    for (const [key,label] of [['receiptsToOrders','Receipt rows linked to POs'],['invoicesToOrders','Invoice rows linked to POs'],['paymentsToInvoices','Payment rows linked to invoices'],['requisitionsToOrders','PO rows linked to requisitions']]) {
      const metric = links[key];
      if (metric && metric.identifiedRows > 0) values.push([label, `${metric.linkedRows} / ${metric.identifiedRows} linked · ${metric.unmatchedIdentifiedRows} unmatched`]);
    }
  }
  values.forEach(([name,value])=>{const card=document.createElement('article');card.className='analysis-metric';const label=document.createElement('span');label.textContent=name;const strong=document.createElement('b');strong.textContent=String(value);card.append(label,strong);metrics.append(card);});
  summary.append(metrics);
  if (Array.isArray(analysis.datasets) && analysis.datasets.length) {
    const datasetsTitle = document.createElement('h3'); datasetsTitle.textContent = 'Uploaded datasets'; summary.append(datasetsTitle);
    const datasetsList = document.createElement('ul'); datasetsList.className = 'analysis-warnings';
    analysis.datasets.forEach((dataset) => {
      const item = document.createElement('li');
      item.textContent = `${dataset.label || dataset.type}: ${dataset.name} · ${Number(dataset.rows || 0).toLocaleString()} rows · ${(dataset.mappedFields || []).length} mapped fields`;
      datasetsList.append(item);
    });
    summary.append(datasetsList);
  }
  if ((analysis.findingCount || 0) > (analysis.findings || []).length) {
    const pageNote = document.createElement('p'); pageNote.className = 'view-note';
    pageNote.textContent = `Showing ${analysis.findings.length} of ${analysis.findingCount} saved findings. Open the Findings page to load additional results.`;
    summary.append(pageNote);
  }
  const caveat=document.createElement('p');caveat.className='analysis-caveat';caveat.textContent=analysis.disclaimer;summary.append(caveat);
  if(analysis.warnings?.length){const warnings=document.createElement('ul');warnings.className='analysis-warnings';analysis.warnings.forEach((message)=>{const li=document.createElement('li');li.textContent=message;warnings.append(li);});summary.append(warnings);}
  host.append(summary);
  const findingsTitle=document.createElement('h3');findingsTitle.textContent='Evidence-based indicators';host.append(findingsTitle);
  if(!analysis.findings.length){const empty=document.createElement('p');empty.className='view-note';empty.textContent='No indicators were detected by the available checks. This is not a guarantee that the dataset is free of procurement risk.';host.append(empty);}
  analysis.findings.forEach((finding)=>{
     const card=document.createElement('article');card.className='finding-card';
     const top=document.createElement('div');top.className='finding-top';
     const title=document.createElement('b');title.textContent=finding.category || finding.title;
     const severity=document.createElement('span');severity.className=finding.severity==='High'?'risk-high':'risk-medium';severity.textContent=finding.severity;
     top.append(title,severity);
     const affected=Number(finding.affectedRecords || finding.evidenceRecords?.length || 1);
     const suppliers=(finding.supplierNames || [finding.supplier]).filter(Boolean);
     const detail=document.createElement('p');detail.textContent=`${affected.toLocaleString()} affected record(s) · ${suppliers.length > 1 ? suppliers.length + ' suppliers' : suppliers[0] || 'Supplier not supplied'} · ${(finding.sourceFiles || []).length} source file(s)`;
     const evidenceButton=document.createElement('button');evidenceButton.type='button';evidenceButton.className='detail-action';evidenceButton.textContent='Review supporting evidence';
     evidenceButton.addEventListener('click',()=>openRecordDetails('findings',[finding.id]));
     const action=document.createElement('button');action.type='button';action.className='row-action';action.textContent='Create Jira investigation';
     action.addEventListener('click',async()=>{action.disabled=true;action.textContent='Creating…';try{const result=await invoke('createFindingIssue',{finding:{id:finding.id,title:finding.title,category:finding.category,severity:finding.severity,supplier:finding.supplier,supplierNames:finding.supplierNames,reference:finding.reference,sourceFiles:finding.sourceFiles,sourceRow:finding.sourceRow,affectedRecords:finding.affectedRecords,evidence:finding.evidence,evidenceReferences:(finding.evidenceRecords||[]).slice(0,10).map(record=>({reference:record.reference,sourceFile:record.sourceFile,sourceRow:record.sourceRow,supplier:record.supplier}))}});if(!result?.success)throw new Error(result?.error||'Jira issue creation failed.');action.textContent=result.issueKey+' created';notify(result.message||'Jira investigation created.');}catch(error){action.disabled=false;action.textContent='Create Jira investigation';notify(error.message||'Could not create Jira issue.');}});
     card.append(top,detail,evidenceButton,action);host.append(card);
   });
   const suppliersTitle=document.createElement('h3');suppliersTitle.textContent='Supplier risk overview';host.append(suppliersTitle);
  const supplierTable=document.createElement('div');supplierTable.className='table-wrap';
  const table=document.createElement('table');const head=document.createElement('thead');const tr=document.createElement('tr');
  const multiDataset = Number(analysis.datasetCount || 0) > 0;
  const supplierHeadings = multiDataset ? ['Supplier','Records','Indicators','Purchasing value','Potential exposure','Risk'] : ['Supplier','Records','Delivery flags','Price flags','Potential exposure','Risk'];
  supplierHeadings.forEach(text=>{const th=document.createElement('th');th.textContent=text;tr.append(th);});head.append(tr);table.append(head);
  const body=document.createElement('tbody');analysis.suppliers.forEach(supplier=>{const row=document.createElement('tr');const values=multiDataset
    ? [supplier.supplier,supplier.records,supplier.flags,(supplier.currency?supplier.currency+' ':'')+Number(supplier.value || 0).toLocaleString(),(supplier.currency?supplier.currency+' ':'')+Number(supplier.potentialExposure || 0).toLocaleString(),supplier.risk]
    : [supplier.supplier,supplier.records,supplier.deliveryFlags,supplier.priceFlags,(supplier.currency?supplier.currency+' ':'')+Number(supplier.potentialExposure || 0).toLocaleString(),supplier.risk];
    values.forEach(value=>{const td=document.createElement('td');td.textContent=String(value ?? '—');row.append(td);});body.append(row);});table.append(body);supplierTable.append(table);host.append(supplierTable);
}

loadContext();
