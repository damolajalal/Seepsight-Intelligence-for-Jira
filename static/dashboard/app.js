import { view, invoke as forgeInvoke, rovo } from '@forge/bridge';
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
const companyModeButton = document.getElementById('company-mode');
const demoModeButton = document.getElementById('demo-mode');
rovoButton?.addEventListener('click', async () => {
  rovoButton.disabled = true;
  try {
    // Attempt to open the installed native Forge agent directly. The isEnabled()
    // preflight can return false in Rovo-enabled Codegeist sites even when the
    // agent is installed and accessible; rovo.open provides the authoritative result.
    const isLiveWorkspace = activeWorkspaceMode === 'company';
    const prompt = isLiveWorkspace
      ? `WORKSPACE MODE: LIVE COMPANY ANALYSIS. Selected Jira project key: ${activeProjectKey || 'use the current Jira project context'}. Include projectKey="${activeProjectKey || ''}" in every Seepsight action when a project key is required. Use workspaceMode="live" to review only the latest uploaded analysis saved for this Jira project. Summarise priority findings, source evidence and missing data. Never use demo fixtures.`
      : 'WORKSPACE MODE: DEMO SAMPLE ONLY. Use the Seepsight actions with workspaceMode="demo". Review the built-in synthetic procurement sample and clearly label all results as synthetic. You may create ONE consolidated Jira investigation containing every individually documented demo finding only when the user explicitly asks you to create it. Then retrieve its status and support assignment to a Jira user assignable to the current project. Never access or imply any company upload.';
    await rovo.open({ type: 'forge', agentName: 'Seepsight Procurement', agentKey: 'seepsight-procurement-agent', prompt });
  } catch (error) {
    notify(error?.message || 'Could not open the Seepsight Rovo agent.');
  } finally {
    rovoButton.disabled = false;
  }
});
const secondaryView = document.getElementById('secondary-view');
const overviewNodes = [...document.querySelectorAll('.metrics,.content-grid,.relationship-panel,.table-panel')];
let dialogOpener = null;
let dialogFallbackFocus = null;
let workspaceData = { mode: 'preview', linked: false, stale: false, findings: [], analysisTables: {}, analysisContext: {}, syncedAt: null, companyName: null, hasSnapshot: false };
const labels = { overview: 'Overview', analysis: 'Analyse data', investigations: 'Investigations', findings: 'Findings', suppliers: 'Suppliers', actions: 'Actions' };
let currentAnalysis = null;
let jiraSiteUrl = '';
let activeWorkspaceMode = 'demo';
let activeProjectKey = null;

async function invoke(resolverName, payload) {
  const request = { ...(payload && typeof payload === 'object' ? payload : {}) };
  if (activeProjectKey) request.projectKey = activeProjectKey;
  return forgeInvoke(resolverName, Object.keys(request).length ? request : undefined);
}
let activeView = 'overview';
let workspaceModeInitialised = false;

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
    ['FND-102','Approval took longer than target','Process delay','Medium','Open'],
    ['FND-111','Invoice reference appears more than once','Duplicate invoice indicator','High','Needs validation'],
    ['FND-114','Multiple purchase orders linked to one requisition','Purchase-order fragmentation','Medium','Evidence review'],
    ['FND-117','No matching approval row in the supplied extract','Approval evidence gap','High','Evidence review']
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

async function renderTable(viewName) {
  const hasLocalAnalysis = activeWorkspaceMode === 'company' && Boolean(currentAnalysis);
  const isLive = activeWorkspaceMode === 'company';
  const isDemo = activeWorkspaceMode === 'demo';
  const localRows = viewName === 'findings' ? (currentAnalysis?.findings || []).map((finding) => [String(finding.id || 'Finding'), String(finding.category || finding.title || 'Procurement indicator'), String(finding.affectedRecords || finding.evidenceRecordCount || 1), (finding.supplierNames || [finding.supplier]).join(', '), String(finding.severity || 'Review'), String(finding.status || 'Needs verification')]) : viewName === 'suppliers' ? (currentAnalysis?.suppliers || []).map((supplier, index) => [String(index + 1), String(supplier.supplier || 'Unspecified supplier'), String(supplier.flags ?? ((supplier.deliveryFlags || 0) + (supplier.priceFlags || 0))), String(supplier.currency || '') + ' ' + Number(supplier.potentialExposure || 0).toLocaleString(), String(supplier.risk || 'Review')]) : null;
  const rows = isLive ? (localRows || []) : (isDemo && viewName === 'investigations' ? [] : (demoRows[viewName] || []));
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
  eyebrow.textContent = hasLocalAnalysis && localRows ? 'JIRA-NATIVE COMPANY ANALYSIS' : isLive ? 'COMPANY WORKSPACE · NO UPLOAD' : 'DEMO SAMPLE ONLY';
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
  emptyState.textContent = isLive ? (currentAnalysis ? `No ${labels[viewName].toLowerCase()} records were detected in the latest uploaded company analysis.` : 'No company analysis has been uploaded yet. Use Analyse data to populate this workspace.') : 'No matching sample records.';
  const note = document.createElement('p');
  note.className = 'view-note';
  note.textContent = isLive ? (currentAnalysis ? `Company data from ${currentAnalysis.datasetCount || currentAnalysis.datasets?.length || 0} uploaded datasets · ${Number(currentAnalysis.rowCount || 0).toLocaleString()} source rows analysed.` : 'This company workspace contains no uploaded analysis yet. Demo sample records are kept separate.') : 'These sample records demonstrate the intended workflow. They are illustrative only and are not company findings.';
  secondaryView.append(panelHead, wrap, emptyState, note);

  if (viewName === 'findings' && ((isLive && currentAnalysis && Number(currentAnalysis.findingCount || currentAnalysis.findings?.length || 0) > 0) || isDemo)) {
    const investigationAction = document.createElement('div');
    investigationAction.className = 'investigation-action';
    const actionNote = document.createElement('p');
    actionNote.className = 'view-note';
    actionNote.textContent = isDemo ? 'Send all individually documented synthetic demo findings to the same Jira project as one clearly labelled demo investigation.' : 'Send the complete analysis to Jira as one investigation. Every finding and its reference will be included in the same Jira issue.';
    const createButton = document.createElement('button');
    createButton.type = 'button';
    createButton.className = 'upload-submit';
    const findingCount = isDemo ? demoRows.findings.length : Number(currentAnalysis.findingCount || currentAnalysis.findings.length);
    createButton.textContent = 'Create one investigation for all ' + findingCount.toLocaleString() + (isDemo ? ' demo findings' : ' findings');
    createButton.addEventListener('click', async () => {
      createButton.disabled = true;
      createButton.textContent = 'Creating Jira investigation…';
      try {
        const result = await invoke('createProcurementInvestigation', { workspaceMode: isDemo ? 'demo' : 'live' });
        if (!result?.success) throw new Error(result?.error || 'Jira investigation could not be created.');
        notify(result.message || ('Investigation ' + result.issueKey + ' is ready in Jira.'));
        setView('investigations');
      } catch (error) {
        notify(error?.message || 'Could not create the consolidated Jira investigation.');
        createButton.disabled = false;
        createButton.textContent = 'Retry creating the investigation';
      }
    });
    investigationAction.append(actionNote, createButton);
    secondaryView.append(investigationAction);
  }
  if (viewName === 'investigations' && (isLive || isDemo)) {
    const statusPanel = document.createElement('section');
    statusPanel.className = 'panel investigation-status';
    const statusHeading = document.createElement('h3');
    statusHeading.textContent = 'Consolidated Jira investigation';
    const statusText = document.createElement('p');
    statusText.className = 'view-note';
    statusText.textContent = isDemo ? 'Checking Jira for the consolidated synthetic demo investigation…' : currentAnalysis ? 'Checking Jira for the investigation linked to this analysis…' : 'Upload and analyse company procurement data to begin an investigation.';
    statusPanel.append(statusHeading, statusText);
    secondaryView.prepend(statusPanel);

    let assignPanel = null;
    if (currentAnalysis || isDemo) {
      assignPanel = document.createElement('div');
      assignPanel.className = 'investigation-assign';
      const assignLabel = document.createElement('label');
      assignLabel.textContent = 'Assign investigation to';
      assignLabel.htmlFor = 'investigation-assignee-search';
      const userSearch = document.createElement('input');
      userSearch.id = 'investigation-assignee-search';
      userSearch.type = 'search';
      userSearch.autocomplete = 'off';
      userSearch.placeholder = 'Search Jira users by name…';
      userSearch.setAttribute('aria-label', 'Search assignable Jira users');
      const userSelect = document.createElement('select');
      userSelect.id = 'investigation-assignee-select';
      userSelect.setAttribute('aria-label', 'Choose investigation assignee');
      userSelect.disabled = true;
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Search for a user first';
      userSelect.append(placeholder);
      const assignButton = document.createElement('button');
      assignButton.type = 'button';
      assignButton.className = 'upload-submit';
      assignButton.textContent = 'Assign investigation';
      assignButton.disabled = true;
      const assignMessage = document.createElement('p');
      assignMessage.className = 'view-note';
      assignMessage.setAttribute('aria-live', 'polite');
      let searchTimer;
      userSearch.addEventListener('input', () => {
        window.clearTimeout(searchTimer);
        userSelect.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: 'Searching…' }));
        userSelect.disabled = true;
        assignButton.disabled = true;
        const query = userSearch.value.trim();
        if (query.length < 2) {
          userSelect.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: 'Enter at least two characters' }));
          return;
        }
        searchTimer = window.setTimeout(async () => {
          try {
            const result = await invoke('searchInvestigationAssignees', { query });
            userSelect.replaceChildren();
            (result?.users || []).forEach((user) => {
              const option = document.createElement('option');
              option.value = user.accountId;
              option.textContent = user.displayName + (user.emailAddress ? ' · ' + user.emailAddress : '');
              userSelect.append(option);
            });
            if (!result?.users?.length) userSelect.append(Object.assign(document.createElement('option'), { value: '', textContent: result?.error || 'No assignable Jira users found' }));
            userSelect.disabled = !result?.users?.length;
            assignButton.disabled = !result?.users?.length;
          } catch (error) {
            userSelect.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: error?.message || 'User search failed' }));
          }
        }, 300);
      });
      assignButton.addEventListener('click', async () => {
        if (!userSelect.value) return;
        assignButton.disabled = true;
        assignButton.textContent = 'Assigning…';
        try {
          const result = await invoke('assignProcurementInvestigation', { workspaceMode: isDemo ? 'demo' : 'live', assigneeAccountId: userSelect.value });
          if (!result?.success) throw new Error(result?.error || 'Assignment failed.');
          assignMessage.textContent = result.message;
          notify(result.message);
          await renderTable('investigations');
        } catch (error) {
          assignMessage.textContent = error?.message || 'Jira assignment failed.';
          assignButton.disabled = false;
          assignButton.textContent = 'Retry assignment';
        }
      });
      assignPanel.append(assignLabel, userSearch, userSelect, assignButton, assignMessage);
      statusPanel.append(assignPanel);
    }
    if (currentAnalysis || isDemo) {
      try {
        const result = await invoke('getProcurementInvestigation', { workspaceMode: isDemo ? 'demo' : 'live' });
        if (result?.error) throw new Error(result.error);
        statusPanel.replaceChildren(statusHeading, assignPanel);
        if (!result?.investigation) {
          assignPanel?.remove();
          statusText.textContent = isDemo ? 'No synthetic demo investigation exists yet. Open Findings and create one containing all documented demo findings.' : 'No consolidated Jira investigation exists yet. Open Findings and create one when the analysis is ready.';
          statusPanel.append(statusText);
        } else {
          const issue = result.investigation;
          const details = document.createElement('p');
          details.className = 'view-note';
          details.textContent = issue.issueKey + ' · ' + issue.status + ' · Assigned to ' + issue.assignee;
          const link = document.createElement('a');
          statusPanel.append(details);
          if (jiraSiteUrl) {
            const link = document.createElement('a');
            link.href = new URL('/browse/' + encodeURIComponent(issue.issueKey), jiraSiteUrl).href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = 'Open investigation in Jira';
            statusPanel.append(link);
          } else {
            const hint = document.createElement('p');
            hint.className = 'view-note';
            hint.textContent = 'Open ' + issue.issueKey + ' from the Jira project issue search.';
            statusPanel.append(hint);
          }
        }
      } catch (error) {
        statusText.textContent = error?.message || 'Could not retrieve the Jira investigation.';
        statusPanel.append(statusText);
      }
    } else statusPanel.append(statusText);
  }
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
  if (activeWorkspaceMode === 'company' && currentAnalysis && viewName === 'findings') {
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
  if (activeWorkspaceMode === 'company' && currentAnalysis && viewName === 'suppliers') {
    const supplier = currentAnalysis.suppliers[Number(record[0]) - 1];
    if (!supplier) return;
    const dialog = document.getElementById('record-dialog');
    if (!dialog.open) { dialogOpener = document.activeElement; dialogFallbackFocus = document.querySelector('.nav-item[aria-current="page"]'); }
    document.getElementById('record-dialog-title').textContent = String(supplier.supplier || 'Supplier');
    document.getElementById('record-dialog-reference').textContent = 'COMPANY SUPPLIER · UPLOADED ANALYSIS';
    document.getElementById('record-dialog-summary').textContent = 'Supplier indicators and purchasing values calculated from the latest uploaded company datasets. Review the underlying source records before making a supplier decision.';
    const detailNode = document.getElementById('record-dialog-fields');
    detailNode.replaceChildren();
    const fields = [['Records', supplier.records], ['Indicators', supplier.flags], ['Purchasing value', (supplier.currency || '') + ' ' + Number(supplier.value || 0).toLocaleString()], ['Potential exposure', (supplier.currency || '') + ' ' + Number(supplier.potentialExposure || 0).toLocaleString()], ['Risk status', supplier.risk]];
    fields.filter(([, value]) => value !== undefined && value !== null && value !== '').forEach(([label, value]) => {
      const item = document.createElement('div'); item.className = 'record-field';
      const key = document.createElement('span'); key.textContent = label;
      const detail = document.createElement('b'); detail.textContent = String(value);
      item.append(key, detail); detailNode.append(item);
    });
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


function formatMetricMoney(value, currency) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'Not available';
  const amount = Number(value);
  const formatted = amount.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return currency ? currency + ' ' + formatted : formatted;
}

function renderExecutiveOverview() {
  const metricsHost = document.querySelector('.metrics');
  const chartsHost = document.querySelector('.content-grid');
  const isDemo = activeWorkspaceMode === 'demo';
  const isCompany = activeWorkspaceMode === 'company' && Boolean(currentAnalysis);
  const summary = currentAnalysis?.summary || {};
  const currency = summary.currency === 'Multiple currencies' ? null : summary.currency || null;
  const metrics = isCompany ? [
    ['Purchase orders', Number(summary.totalOrders ?? 0).toLocaleString(), 'Orders in the latest uploaded analysis'],
    ['Orders with findings', Number(summary.ordersWithIssues ?? 0).toLocaleString(), 'Distinct purchase orders linked to indicators'],
    ['Issue categories', Number(summary.findings ?? currentAnalysis.findingCount ?? currentAnalysis.findings?.length ?? 0).toLocaleString(), 'Evidence-based categories requiring review'],
    ['Purchasing value', formatMetricMoney(summary.totalSpend, currency), summary.totalSpend == null ? 'Not consolidated across currencies' : 'Value of uploaded purchase orders'],
    ['Potential exposure', formatMetricMoney(summary.potentialExposure, currency), 'Indicative exposure · not confirmed loss']
  ] : isDemo ? [
    ['Purchase orders', '2,437', 'Synthetic demonstration dataset'],
    ['Orders with findings', '1,013', 'Synthetic sample orders requiring review'],
    ['Issue categories', '6', 'Illustrative control categories'],
    ['Purchasing value', 'NGN 14,754,723,040', 'Synthetic sample purchasing value'],
    ['Potential exposure', 'NGN 148,489,249', 'Illustrative exposure · not confirmed loss']
  ] : [
    ['Purchase orders', '—', 'Upload company purchase-order data'],
    ['Orders with findings', '—', 'Calculated after company analysis'],
    ['Issue categories', '—', 'Calculated from uploaded company records'],
    ['Purchasing value', 'Not available', 'No company analysis has been uploaded'],
    ['Potential exposure', 'Not available', 'No company analysis has been uploaded']
  ];
  if (metricsHost) {
    metricsHost.replaceChildren();
    metrics.forEach(([label, value, foot]) => {
      const card = document.createElement('article'); card.className = 'metric';
      const name = document.createElement('div'); name.className = 'metric-label'; name.textContent = label;
      const amount = document.createElement('div'); amount.className = 'metric-value'; amount.textContent = value;
      const note = document.createElement('div'); note.className = 'metric-foot'; note.textContent = foot;
      card.append(name, amount, note); metricsHost.append(card);
    });
  }
  if (!chartsHost) return;
  const exposurePanel = chartsHost.querySelector('.exposure');
  const riskPanel = chartsHost.querySelector('.risk');
  if (exposurePanel) {
    const eyebrow = exposurePanel.querySelector('.eyebrow'); if (eyebrow) eyebrow.textContent = isCompany ? 'SUPPLIER EXPOSURE' : isDemo ? 'DEMO · SUPPLIER EXPOSURE' : 'COMPANY DATA · SUPPLIER EXPOSURE';
    const heading = exposurePanel.querySelector('h2'); if (heading) heading.textContent = 'Potential exposure by supplier';
    const pill = exposurePanel.querySelector('.pill'); if (pill) pill.textContent = isCompany ? 'Latest uploaded analysis' : isDemo ? 'Synthetic sample' : 'Awaiting company upload';
    const chart = exposurePanel.querySelector('.chart');
    if (chart) {
      chart.replaceChildren();
      const suppliers = isCompany ? (currentAnalysis?.summary?.topSuppliers || currentAnalysis?.suppliers || []).filter((item) => Number(item.potentialExposure) > 0).sort((a,b) => Number(b.potentialExposure)-Number(a.potentialExposure)).slice(0,6) : [];
      if (isDemo) {
        [['Northstar Supplies',58400000],['Greenfield Trading',39700000],['Westline Partners',28100000],['Other suppliers',22289249]].forEach(([supplier,value])=>suppliers.push({supplier,potentialExposure:value,currency:'NGN'}));
      }
      if (!suppliers.length) {
        const empty=document.createElement('p');empty.className='view-note';empty.textContent='No supplier-level exposure is available in this analysis.';chart.append(empty);
      } else {
        const max=Math.max(...suppliers.map((item)=>Number(item.potentialExposure)||0),1);
        suppliers.forEach((item)=>{
          const row=document.createElement('div');row.className='exposure-bar-row';
          const name=document.createElement('span');name.className='exposure-bar-name';name.textContent=String(item.supplier||'Unspecified supplier');
          const track=document.createElement('div');track.className='exposure-bar-track';
          const bar=document.createElement('i');bar.style.width=Math.max(2,(Number(item.potentialExposure)/max)*100)+'%';track.append(bar);
          const amount=document.createElement('b');amount.className='exposure-bar-value';amount.textContent=formatMetricMoney(item.potentialExposure,item.currency||currency);
          row.append(name,track,amount);chart.append(row);
        });
      }
    }
  }
  if (riskPanel) {
    const eyebrow=riskPanel.querySelector('.eyebrow');if(eyebrow)eyebrow.textContent=isCompany?'FINDINGS DISTRIBUTION':isDemo?'DEMO · FINDINGS DISTRIBUTION':'COMPANY DATA · FINDINGS DISTRIBUTION';
    const heading=riskPanel.querySelector('h2');if(heading)heading.textContent='Issue categories';
    const wrap=riskPanel.querySelector('.donut-wrap');
    if(wrap){
      wrap.replaceChildren();
      const findings=currentAnalysis?.findings||[];
      const grouped=new Map();
      (summary.categoryDistribution||[]).forEach((item)=>{const category=String(item.category||'Other');grouped.set(category,(grouped.get(category)||0)+(Number(item.count)||0));});
      if(!grouped.size) findings.forEach((finding)=>{const label=String(finding.category||finding.title||'Other');grouped.set(label,(grouped.get(label)||0)+1);});
      const entries=isCompany?[...grouped.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5):isDemo?[['Delivery variance',3],['Price movement',2],['Approval delays',1]]:[];
      const total=entries.reduce((sum,item)=>sum+item[1],0);
      const donut=document.createElement('div');donut.className='donut';
      const center=document.createElement('div');const count=document.createElement('b');count.textContent=String(isCompany?(summary.findings??currentAnalysis.findingCount??findings.length):isDemo?6:0);
      const caption=document.createElement('small');caption.textContent='issue categories';center.append(count,caption);donut.append(center);
      if(total){let cursor=0;const palette=['#47796B','#8BAAA0','#D18A58','#AAB7B2','#557B91'];const stops=entries.map((entry,index)=>{const start=cursor;cursor+=entry[1]/total*100;return palette[index%palette.length]+' '+start+'% '+cursor+'%';});donut.style.background='conic-gradient('+stops.join(',')+')';}
      const legend=document.createElement('div');legend.className='legend';
      entries.forEach(([label,value],index)=>{const line=document.createElement('span');const swatch=document.createElement('i');swatch.style.background=['#47796B','#8BAAA0','#D18A58','#AAB7B2','#557B91'][index%5];const name=document.createElement('span');name.textContent=label;const amount=document.createElement('b');amount.textContent=total?Math.round(value/total*100)+'%':'';line.append(swatch,name,amount);legend.append(line);});
      if(!entries.length){const empty=document.createElement('p');empty.className='view-note';empty.textContent='No issue categories have been recorded yet.';legend.append(empty);}
      wrap.append(donut,legend);
    }
  }
  const relationshipHost=document.getElementById('relationship-list');
  const relationshipMode=document.getElementById('relationship-mode');
  if(relationshipHost){
    relationshipHost.replaceChildren();
    const links=isCompany?[
      ['Orders linked to receipts',currentAnalysis.relationships?.ordersToReceipts],
      ['Orders linked to invoices',currentAnalysis.relationships?.ordersToInvoices],
      ['Invoices linked to payments',currentAnalysis.relationships?.invoicesToPayments],
      ['Orders linked to products',currentAnalysis.relationships?.ordersToProducts],
      ['Orders linked to branches',currentAnalysis.relationships?.ordersToBranches],
      ['Orders linked to price amendments',currentAnalysis.relationships?.ordersToPriceAmendments]
    ]:isDemo?[
      ['Purchase orders ↔ goods receipts','Sample relationship'],
      ['Purchase orders ↔ supplier invoices','Sample relationship'],
      ['Supplier invoices ↔ payments','Sample relationship'],
      ['Purchase orders ↔ product master','Sample relationship'],
      ['Purchase orders ↔ branches','Sample relationship'],
      ['Purchase orders ↔ price amendments','Sample relationship']
    ]:[
      ['Purchase orders ↔ goods receipts','Not yet analysed'],
      ['Purchase orders ↔ supplier invoices','Not yet analysed'],
      ['Supplier invoices ↔ payments','Not yet analysed'],
      ['Purchase orders ↔ product master','Not yet analysed'],
      ['Purchase orders ↔ branches','Not yet analysed'],
      ['Purchase orders ↔ price amendments','Not yet analysed']
    ];
    links.forEach(([label,value])=>{
      const item=document.createElement('div');item.className='relationship-item';
      const name=document.createElement('span');name.textContent=label;
      const count=document.createElement('b');count.textContent=isCompany?Number(value||0).toLocaleString()+' matched':isDemo?'Illustrative':'Awaiting upload';
      item.append(name,count);relationshipHost.append(item);
    });
  }
  if(relationshipMode) relationshipMode.textContent=isCompany?'Latest company upload':isDemo?'Demo · synthetic links':'Company · awaiting upload';
  const queueTitle = document.getElementById('recent-queue-title');
  const queueBody = document.getElementById('recent-investigations-body');
  const queueLastHeading = document.getElementById('recent-queue-last-heading');
  if (queueTitle) queueTitle.textContent = isDemo ? 'Recent investigations' : 'Priority findings';
  const queueAction = document.getElementById('recent-queue-action');
  if (queueAction) {
    queueAction.textContent = isDemo ? 'View all →' : 'View findings →';
    queueAction.dataset.view = isDemo ? 'investigations' : 'findings';
  }
  if (queueLastHeading) queueLastHeading.textContent = isCompany ? 'SOURCE FILES' : isDemo ? 'UPDATED' : 'SOURCE FILES';
  if (queueBody) {
    queueBody.replaceChildren();
    const queueItems = isCompany
      ? (currentAnalysis.findings || []).slice(0, 5).map((finding) => ({
          id: finding.id,
          title: finding.category || finding.title || 'Procurement indicator',
          description: finding.title && finding.category && finding.title !== finding.category ? finding.title : '',
          supplier: (finding.supplierNames || [finding.supplier]).filter(Boolean).slice(0, 2).join(', ') || 'Supplier not supplied',
          severity: finding.severity || 'Review',
          status: finding.status || 'Needs verification',
          source: (finding.sourceFiles || []).join(', ') || 'Source file unavailable'
        }))
      : isDemo
        ? demoRows.investigations.slice(0, 3).map((row, index) => ({
            id: row[0], title: row[1], description: '', supplier: row[2], severity: row[3], status: row[4],
            source: ['Today', 'Yesterday', '2 days ago'][index]
          }))
        : [];
    if (!queueItems.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td'); cell.colSpan = 5;
      cell.textContent = currentAnalysis ? 'No priority findings were detected in the latest uploaded company analysis. This does not guarantee the data is free of risk.' : 'No company findings yet. Upload procurement datasets to populate this priority queue.';
      row.append(cell); queueBody.append(row);
    } else {
      queueItems.forEach((item) => {
        const row = document.createElement('tr');
        const titleCell = document.createElement('td');
        const name = document.createElement('b'); name.textContent = item.title;
        const reference = document.createElement('small'); reference.textContent = item.id + (isDemo ? ' · DEMO SAMPLE' : ' · COMPANY FINDING') + (item.description ? ' · ' + item.description : '');
        titleCell.append(name, reference);
        const supplierCell = document.createElement('td'); supplierCell.textContent = item.supplier;
        const riskCell = document.createElement('td'); const risk = document.createElement('span');
        risk.className = String(item.severity).toLowerCase() === 'high' ? 'risk-high' : 'risk-medium';
        risk.textContent = item.severity; riskCell.append(risk);
        const statusCell = document.createElement('td'); const status = document.createElement('span');
        status.className = 'status'; status.textContent = item.status; statusCell.append(status);
        const sourceCell = document.createElement('td'); sourceCell.textContent = item.source;
        row.append(titleCell, supplierCell, riskCell, statusCell, sourceCell); queueBody.append(row);
      });
    }
  }
  const notice=document.querySelector('.notice');
  if(notice) notice.textContent=isCompany
    ? 'LIVE COMPANY ANALYSIS · Figures below are calculated from the latest successful upload saved to this Jira project. Potential exposure is not confirmed loss.'
    : isDemo ? 'DEMO WORKSPACE · Synthetic sample figures only. This workspace is read-only and separate from uploaded company data.'
      : 'COMPANY WORKSPACE · No company dataset has been uploaded yet. Demo figures are not shown in this workspace.';
}

function setWorkspaceMode(mode) {
  if (!['company', 'demo'].includes(mode)) return;
  activeWorkspaceMode = mode;
  companyModeButton?.classList.toggle('active', mode === 'company');
  demoModeButton?.classList.toggle('active', mode === 'demo');
  companyModeButton?.setAttribute('aria-pressed', String(mode === 'company'));
  demoModeButton?.setAttribute('aria-pressed', String(mode === 'demo'));
  if (activeView === 'overview') renderExecutiveOverview();
  else if (activeView !== 'analysis') renderTable(activeView);
  if (mode === 'company' && !currentAnalysis) notify('Company workspace is ready. Upload datasets to populate it.');
}

companyModeButton?.addEventListener('click', () => setWorkspaceMode('company'));
demoModeButton?.addEventListener('click', () => setWorkspaceMode('demo'));

function setView(nextView) {
  if (!labels[nextView]) return;
  activeView = nextView;
  title.textContent = labels[nextView];
  document.querySelectorAll('.nav-item').forEach((button) => {
    const isCurrent = button.dataset.view === nextView;
    button.classList.toggle('active', isCurrent);
    if (isCurrent) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const isOverview = nextView === 'overview';
  overviewNodes.forEach((node) => { node.hidden = !isOverview; });
  secondaryView.hidden = isOverview;
  if (isOverview) renderExecutiveOverview();
  else if (nextView === 'analysis') renderUploadView();
  else renderTable(nextView);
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
    try {
      const candidateSiteUrl = new URL(context?.siteUrl || '');
      if (candidateSiteUrl.protocol === 'https:') jiraSiteUrl = candidateSiteUrl.origin;
    } catch { jiraSiteUrl = ''; }
    const contextProjectKey = context?.extension?.project?.key || null;
    const project = await invoke('getProjectContext');
    activeProjectKey = contextProjectKey || project?.projectKey || null;
    const projectSelect = document.getElementById('project-select');
    if (activeProjectKey) {
      projectChip.textContent = `Jira project · ${activeProjectKey}`;
      if (projectSelect) projectSelect.hidden = true;
    } else {
      const listing = await invoke('listAccessibleProjects');
      const projects = Array.isArray(listing?.projects) ? listing.projects : [];
      if (!projects.length) throw new Error(listing?.error || 'No accessible Jira projects were returned.');
      if (projectSelect) {
        projectSelect.replaceChildren();
        projects.forEach((item) => {
          const option = document.createElement('option');
          option.value = item.key;
          option.textContent = `${item.name} (${item.key})`;
          projectSelect.append(option);
        });
        projectSelect.hidden = false;
        if (!activeProjectKey || !projects.some((item) => item.key === activeProjectKey)) activeProjectKey = projects[0].key;
        projectSelect.value = activeProjectKey;
        projectSelect.onchange = async () => {
          activeProjectKey = projectSelect.value;
          projectChip.textContent = `Jira project · ${activeProjectKey}`;
          const next = await invoke('getProcurementAnalysis');
          currentAnalysis = next?.analysis || null;
          setWorkspaceMode(currentAnalysis ? 'company' : 'demo');
          renderExecutiveOverview();
          notify(currentAnalysis ? 'Selected project analysis loaded.' : 'Selected project has no saved analysis yet.');
        };
      }
      projectChip.textContent = `Jira project · ${activeProjectKey}`;
    }
    const saved = await invoke('getProcurementAnalysis');
    currentAnalysis = saved?.analysis || null;
    if (!workspaceModeInitialised) {
      setWorkspaceMode(currentAnalysis ? 'company' : 'demo');
      workspaceModeInitialised = true;
    } else {
      setWorkspaceMode(activeWorkspaceMode);
    }
    connectionLabel.textContent = 'Jira connected · Native analysis';
    connectionLabel.dataset.state = 'connected';
    const notice = document.querySelector('.notice');
    if (notice) notice.textContent = 'Jira-native workspace · Procurement files are analysed in this app. External Hub sync is paused.';
    if (currentAnalysis) notify('Your latest saved procurement analysis is ready.');
    renderExecutiveOverview();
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
      const evidenceUploadId='upload-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
      const evidenceUploads=[];
      const compactFindings=analysis.findings.map((finding)=> {
        const records=Array.isArray(finding.evidenceRecords)?finding.evidenceRecords:[];
        const maxChunkBytes=180*1024;
        let chunkRecords=[];
        let chunkBytes=2;
        let chunkIndex=0;
        const evidenceChunkSizes=[];
        for(const record of records) {
          const recordBytes=JSON.stringify(record).length*2+1;
          if(recordBytes>maxChunkBytes) throw new Error('A single supporting record is too large to store safely. Remove unusually large cells or split that source file.');
          if(chunkRecords.length && (chunkRecords.length>=100 || chunkBytes+recordBytes>maxChunkBytes)) {
            evidenceUploads.push({uploadId:evidenceUploadId,findingId:finding.id,chunkIndex:chunkIndex++,records:chunkRecords});
            evidenceChunkSizes.push(chunkRecords.length);
            chunkRecords=[];
            chunkBytes=2;
          }
          chunkRecords.push(record);
          chunkBytes+=recordBytes;
        }
        if(chunkRecords.length) {
          evidenceUploads.push({uploadId:evidenceUploadId,findingId:finding.id,chunkIndex,records:chunkRecords});
          evidenceChunkSizes.push(chunkRecords.length);
        }
        const {evidenceRecords,...compact}=finding;
        return {...compact,evidenceRecordCount:records.length,evidenceChunkCount:evidenceChunkSizes.length,evidenceChunkSizes};
      });
      status.textContent='Saving evidence-backed findings securely…';
      for(let index=0;index<evidenceUploads.length;index+=1) {
        const chunk=evidenceUploads[index];
        const result=await invoke('saveProcurementEvidenceChunk',chunk);
        if(!result?.success) throw new Error(result?.error||'A supporting evidence chunk could not be saved. The previous analysis has been retained.');
        status.textContent='Saving supporting evidence '+(index+1)+' of '+evidenceUploads.length+'…';
      }
      const savePayload={...analysis,evidenceUploadId,findings:compactFindings};
      const saved=await invoke('saveProcurementAnalysis',{analysis:savePayload});
      if(!saved?.success)throw new Error(saved?.error||'The analysis could not be saved to this Jira project.');
      currentAnalysis={...(saved.analysis||savePayload),findings:(saved.analysis?.findings||compactFindings),findingCount:analysis.findings.length};
      setWorkspaceMode('company');
      renderExecutiveOverview();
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
  const values = [['Issue categories',analysis.summary.findings],['Affected records',analysis.summary.affectedRecords ?? analysis.findings.reduce((sum,item)=>sum+(item.affectedRecords || 1),0)],['High-risk categories',analysis.summary.highRisk],['Potential exposure',exposureLabel]];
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

renderExecutiveOverview();
loadContext();
