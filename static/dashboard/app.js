import { view, invoke, requestRemote } from '@forge/bridge';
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
const labels = { overview: 'Overview', investigations: 'Investigations', findings: 'Findings', suppliers: 'Suppliers', actions: 'Actions' };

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
  let forgeHealthLabel = 'Forge status unavailable';
  connectionLabel.textContent = 'Checking Forge connection…';
  connectionLabel.dataset.state = 'checking';
  try {
    const health = await invoke('getHealth');
    if (health?.status === 'scaffold') {
      forgeHealthLabel = 'Forge connected';
      connectionLabel.textContent = forgeHealthLabel;
      connectionLabel.dataset.state = 'connected';
    } else {
      forgeHealthLabel = 'Forge status unavailable';
      connectionLabel.textContent = forgeHealthLabel;
      connectionLabel.dataset.state = 'warning';
    }
    const context = await view.getContext();
    const projectKey = context?.extension?.project?.key;
    if (projectKey) projectChip.textContent = `Jira project · ${projectKey}`;
    const project = await invoke('getProjectContext');
    if (project?.projectKey) projectChip.textContent = `Jira project · ${project.projectKey}`;
    const response = await requestRemote('seepsight-cloudflare', { path: '/api/v1/jira/workspace', method: 'GET' });
    if (!response.ok) throw new Error('Live workspace request failed (' + response.status + ').');
    const live = await response.json();
    if (live?.linked === true && live?.mode === 'live') {
      workspaceData = { mode: 'live', linked: true, stale: false, hasSnapshot: live.has_snapshot === true, findings: Array.isArray(live.findings) ? live.findings : [], analysisTables: live.analysis_tables && typeof live.analysis_tables === 'object' ? live.analysis_tables : {}, analysisContext: live.analysis_context && typeof live.analysis_context === 'object' ? live.analysis_context : {}, syncedAt: live.synced_at || null, analysisId: live.analysis_id || null, companyName: live.company_name || null };
      connectionLabel.textContent = live.has_snapshot ? 'Live data · ' + (workspaceData.companyName || 'Workspace') : 'Workspace linked · awaiting first sync';
      connectionLabel.dataset.state = 'connected';
    } else {
      workspaceData = { mode: 'preview', linked: false, findings: [], analysisTables: {}, analysisContext: {}, syncedAt: null, companyName: null, hasSnapshot: false };
      connectionLabel.textContent = forgeHealthLabel + ' · Preview data';
      connectionLabel.dataset.state = 'warning';
    }
    const active = document.querySelector('.nav-item[aria-current="page"]')?.dataset.view;
    if (active === 'overview' && workspaceData.mode === 'live') setView('overview');
    else if (active && active !== 'overview') renderTable(active);
    const notice = document.querySelector('.notice');
    if (notice) notice.textContent = workspaceData.mode === 'live' ? 'Live workspace · Company-specific Seepsight analysis and supporting tables.' : 'Preview workspace · Figures are illustrative sample data, not live procurement findings.';
    const footerNote = document.querySelector('footer span');
    if (footerNote) footerNote.textContent = workspaceData.mode === 'live' ? 'Evidence-first procurement intelligence · Live workspace' : 'Evidence-first procurement intelligence · Preview build';
    return true;
  } catch {
    if (workspaceData.mode === 'live') {
      workspaceData.stale = true;
      connectionLabel.textContent = 'Last synced live data · refresh unavailable';
      const active = document.querySelector('.nav-item[aria-current="page"]')?.dataset.view;
      if (active === 'overview') renderLiveOverview();
      else if (active) renderTable(active);
    } else {
      connectionLabel.textContent = 'Live connection unavailable · Preview data';
    }
    connectionLabel.dataset.state = 'warning';
    return false;
  }
}

loadContext();
