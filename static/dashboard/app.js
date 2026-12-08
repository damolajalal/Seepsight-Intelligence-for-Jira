import { view, invoke } from '@forge/bridge';
import { unzipSync } from 'fflate';
import { analyseProcurementRecords, parseCsv, parseJsonRecords } from './procurement-analysis.mjs';
import { getRelatedRecords } from './workflow-links.mjs';
import { filterRecords, getVisibleRecordCount } from './table-utils.mjs';

const title = document.getElementById('page-title');
const toast = document.getElementById('toast');
const projectChip = document.getElementById('project-chip');
const connectionLabel = document.getElementById('connection-label');
const refreshButton = document.getElementById('refresh');
const secondaryView = document.getElementById('secondary-view');
const overviewNodes = [...document.querySelectorAll('.metrics,.content-grid,.table-panel')];
let dialogOpener = null;
let dialogFallbackFocus = null;
let workspaceData = { mode: 'preview', linked: false, stale: false, findings: [], analysisTables: {}, analysisContext: {}, syncedAt: null, companyName: null, hasSnapshot: false };
const labels = { overview: 'Overview', analysis: 'Analyse data', investigations: 'Investigations', findings: 'Findings', suppliers: 'Suppliers', actions: 'Actions' };
let currentAnalysis = null;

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
  if (viewName === 'findings') return workspaceData.findings.map((finding) => [String(finding.finding_id || 'Finding'), String(finding.finding_type || 'Procurement finding'), String(finding.entity || 'Entity not specified'), String(finding.severity || 'Not rated'), 'Awaiting review']);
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
    const caption = document.createElement('p'); caption.className = 'view-note'; caption.textContent = rows.length + ' supporting row(s) received';
    const wrap = document.createElement('div'); wrap.className = 'table-wrap';
    const table = document.createElement('table');
    const columns = [...new Set(rows.slice(0, 20).flatMap((row) => row && typeof row === 'object' ? Object.keys(row) : []))].slice(0, 8);
    if (!columns.length) return;
    const thead = document.createElement('thead'); const headRow = document.createElement('tr');
    columns.forEach((column) => { const th = document.createElement('th'); th.textContent = column.replaceAll('_', ' ').toUpperCase(); headRow.append(th); });
    thead.append(headRow); table.append(thead);
    const tbody = document.createElement('tbody');
    rows.slice(0, 10).forEach((row) => {
      const tr = document.createElement('tr');
      columns.forEach((column) => {
        const td = document.createElement('td'); const value = row?.[column];
        td.textContent = value === null || value === undefined ? '—' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(tbody); wrap.append(table); section.append(heading, caption, wrap); container.append(section);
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
  const rows = isLive ? liveRowsForView(viewName) : (demoRows[viewName] || []);
  const headings = {
    investigations: ['REFERENCE','INVESTIGATION','SUPPLIER','RISK','STATUS'],
    findings: ['REFERENCE','FINDING','CATEGORY','RISK','STATUS'],
    suppliers: ['REFERENCE','SUPPLIER','OPEN ITEMS','EXPOSURE','STATUS'],
    actions: ['REFERENCE','ACTION','OWNER','DUE','STATUS']
  }[viewName];
  secondaryView.replaceChildren();
  const panelHead = document.createElement('div');
  panelHead.className = 'panel-head';
  const headingGroup = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = isLive ? (workspaceData.stale ? 'LAST SYNCED LIVE DATA · REFRESH UNAVAILABLE' : 'LIVE DATA · VERIFIED WORKSPACE') : 'PREVIEW DATA · NOT LIVE';
  const heading = document.createElement('h2');
  heading.textContent = labels[viewName];
  headingGroup.append(eyebrow, heading);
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
  emptyState.textContent = isLive ? `No ${labels[viewName].toLowerCase()} records are included in the latest completed Seepsight analysis.` : 'No matching sample records.';
  const note = document.createElement('p');
  note.className = 'view-note';
  note.textContent = isLive ? (workspaceData.hasSnapshot ? `Live data from ${workspaceData.companyName || 'your linked workspace'} · Analysis ${workspaceData.analysisId || 'latest'} · Synced ${workspaceData.syncedAt ? new Date(workspaceData.syncedAt).toLocaleString() : 'time unavailable'}.` : 'Your Jira account is linked, but no completed Seepsight analysis has been synced yet.') : 'These sample records demonstrate the intended workflow. They are illustrative only and are not company findings.';
  secondaryView.append(panelHead, wrap, emptyState, note);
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

function openRecordDetails(viewName, record) {
  if (!record) return;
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
  const relatedRecords = getRelatedRecords(viewName, record[0], demoRows);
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
  overviewNodes.forEach((node) => { node.hidden = !isOverview || (liveOverview && node !== secondaryView); });
  secondaryView.hidden = !(!isOverview || liveOverview);
  if (liveOverview) renderLiveOverview();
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
  const h2 = document.createElement('h2'); h2.textContent = 'Upload procurement records';
  group.append(eyebrow,h2); heading.append(group); secondaryView.append(heading);
  const intro = document.createElement('p'); intro.className = 'view-note'; intro.textContent = 'Upload a CSV, Excel workbook (.xlsx), or JSON records file. The analysis runs inside this Jira app; no external Seepsight Hub connection is required.';
  secondaryView.append(intro);
  const form = document.createElement('form'); form.className = 'upload-form';
  const label = document.createElement('label'); label.htmlFor = 'procurement-file'; label.textContent = 'Procurement dataset';
  const input = document.createElement('input'); input.id = 'procurement-file'; input.type = 'file'; input.accept = '.csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; input.required = true;
  const help = document.createElement('small'); help.textContent = 'Maximum 5 MB · Up to 5,000 rows · Excel uses the first worksheet.';
  const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'upload-submit'; submit.textContent = 'Analyse procurement data';
  const status = document.createElement('p'); status.id = 'analysis-status'; status.className = 'view-note'; status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  form.append(label,input,help,submit,status); secondaryView.append(form);
  const resultHost = document.createElement('div'); resultHost.id = 'analysis-results'; secondaryView.append(resultHost);
  if (currentAnalysis) renderAnalysisResults(resultHost,currentAnalysis);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { status.textContent = 'This file exceeds the 5 MB upload limit.'; return; }
    submit.disabled = true; submit.textContent = 'Analysing…'; status.textContent = 'Reading and validating the uploaded records…';
    try {
      const extension = file.name.split('.').pop().toLowerCase();
      let records;
      if (extension === 'csv') records = parseCsv(await file.text());
      else if (extension === 'json') records = parseJsonRecords(await file.text());
      else if (extension === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await file.arrayBuffer());
        const firstSheet = workbook.worksheets[0];
        if (!firstSheet) throw new Error('The Excel workbook does not contain a worksheet.');
        const matrix = [];
        firstSheet.eachRow({ includeEmpty: false }, (row) => matrix.push(row.values.slice(1)));
        const headers = (matrix.shift() || []).map((value) => String(value ?? '').trim());
        if (!headers.length || headers.some((value) => !value)) throw new Error('The first Excel row must contain column headers.');
        records = matrix.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
      } else throw new Error('Choose a CSV, Excel workbook (.xlsx), or JSON file.');
      if (!Array.isArray(records) || !records.length) throw new Error('The selected worksheet contains no data rows.');
      if (records.length > 5000) throw new Error('This upload contains more than 5,000 rows. Please split it into smaller files.');
      const analysis = analyseProcurementRecords(records,file.name);
      const saved = await invoke('saveProcurementAnalysis',{analysis});
      if (!saved?.success) throw new Error(saved?.error || 'The analysis could not be saved to this Jira project.');
      currentAnalysis = saved.analysis || analysis;
      status.textContent = `Analysis complete · ${analysis.rowCount.toLocaleString()} rows reviewed.`;
      renderAnalysisResults(resultHost,currentAnalysis);
      notify('Procurement analysis saved to this Jira project.');
    } catch (error) {
      status.textContent = error?.message || 'The file could not be analysed. Check its format and column headers.';
    } finally { submit.disabled = false; submit.textContent = 'Analyse procurement data'; }
  });
}

function renderAnalysisResults(host,analysis) {
  host.replaceChildren();
  const summary = document.createElement('section'); summary.className = 'analysis-summary';
  const heading = document.createElement('h3'); heading.textContent = 'Analysis results';
  const meta = document.createElement('p'); meta.className = 'view-note'; meta.textContent = `${analysis.sourceName} · ${analysis.rowCount} rows · ${new Date(analysis.analysedAt).toLocaleString()}`;
  summary.append(heading,meta);
  const metrics = document.createElement('div'); metrics.className = 'analysis-metrics';
  const values = [['Findings',analysis.summary.findings],['High-risk indicators',analysis.summary.highRisk],['Suppliers reviewed',analysis.summary.suppliers],['Potential exposure',analysis.summary.currency ? analysis.summary.currency+' '+Number(analysis.summary.potentialExposure).toLocaleString() : Number(analysis.summary.potentialExposure).toLocaleString()]];
  values.forEach(([name,value])=>{const card=document.createElement('article');card.className='analysis-metric';const label=document.createElement('span');label.textContent=name;const strong=document.createElement('b');strong.textContent=String(value);card.append(label,strong);metrics.append(card);});
  summary.append(metrics);
  const caveat=document.createElement('p');caveat.className='analysis-caveat';caveat.textContent=analysis.disclaimer;summary.append(caveat);
  if(analysis.warnings?.length){const warnings=document.createElement('ul');warnings.className='analysis-warnings';analysis.warnings.forEach((message)=>{const li=document.createElement('li');li.textContent=message;warnings.append(li);});summary.append(warnings);}
  host.append(summary);
  const findingsTitle=document.createElement('h3');findingsTitle.textContent='Evidence-based indicators';host.append(findingsTitle);
  if(!analysis.findings.length){const empty=document.createElement('p');empty.className='view-note';empty.textContent='No indicators were detected by the available checks. This is not a guarantee that the dataset is free of procurement risk.';host.append(empty);}
  analysis.findings.forEach((finding)=>{
    const card=document.createElement('article');card.className='finding-card';
    const top=document.createElement('div');top.className='finding-top';
    const title=document.createElement('b');title.textContent=finding.title;
    const severity=document.createElement('span');severity.className=finding.severity==='High'?'risk-high':'risk-medium';severity.textContent=finding.severity;
    top.append(title,severity);
    const detail=document.createElement('p');detail.textContent=`${finding.category} · Supplier: ${finding.supplier} · Reference: ${finding.reference} · Source row: ${finding.sourceRow}`;
    const evidence=document.createElement('pre');evidence.textContent=JSON.stringify(finding.evidence,null,2);
    const action=document.createElement('button');action.type='button';action.className='row-action';action.textContent='Create Jira investigation';
    action.addEventListener('click',async()=>{action.disabled=true;action.textContent='Creating…';try{const result=await invoke('createFindingIssue',{finding});if(!result?.success)throw new Error(result?.error||'Jira issue creation failed.');action.textContent=result.issueKey+' created';notify(result.message||'Jira investigation created.');}catch(error){action.disabled=false;action.textContent='Create Jira investigation';notify(error.message||'Could not create Jira issue.');}});
    card.append(top,detail,evidence,action);host.append(card);
  });
  const suppliersTitle=document.createElement('h3');suppliersTitle.textContent='Supplier risk overview';host.append(suppliersTitle);
  const supplierTable=document.createElement('div');supplierTable.className='table-wrap';
  const table=document.createElement('table');const head=document.createElement('thead');const tr=document.createElement('tr');
  ['Supplier','Records','Delivery flags','Price flags','Potential exposure','Risk'].forEach(text=>{const th=document.createElement('th');th.textContent=text;tr.append(th);});head.append(tr);table.append(head);
  const body=document.createElement('tbody');analysis.suppliers.forEach(supplier=>{const row=document.createElement('tr');[supplier.supplier,supplier.records,supplier.deliveryFlags,supplier.priceFlags,(supplier.currency?supplier.currency+' ':'')+Number(supplier.potentialExposure).toLocaleString(),supplier.risk].forEach(value=>{const td=document.createElement('td');td.textContent=String(value);row.append(td);});body.append(row);});table.append(body);supplierTable.append(table);host.append(supplierTable);
}

loadContext();
