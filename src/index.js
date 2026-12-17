import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createHealthPayload } from './health-status.mjs';
import { analyseProcurementDatasets } from '../static/dashboard/multi-dataset-analysis.mjs';
import { demoProcurementFiles } from '../static/dashboard/demo-procurement-fixture.mjs';
import {
  getIssueLoadError,
  isValidJiraIssueKey,
  normaliseJiraIssue
} from './jira-issue.mjs';

const resolver = new Resolver();
const TEAMWORK_GRAPH_QUERY_KEY = '8a9a7c4e-6946-4228-9fbc-9672afdbc881';
const TEAMWORK_GRAPH_QUERY = `
query Seepsight_UserTeams($queryKey: String!, $queryParams: CypherRequestParams) {
  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {
    edges {
      node {
        columns {
          key
          value {
            __typename
            ... on CypherQueryResultListNode {
              nodes {
                id
                data {
                  __typename
                  ... on AtlassianTeam {
                    id
                    displayName
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;
const EVIDENCE_IDS = new Set(['purchase-order', 'delivery-confirmation', 'goods-received-note']);
const SOURCE_TABLE_CHUNK_LIMIT = 120000;

function getReviewKey(context) {
  const cloudId = context?.cloudId;
  const issueKey = context?.extension?.issue?.key;
  if (!cloudId || !isValidJiraIssueKey(issueKey)) return null;
  return `evidence-review:${cloudId}:${issueKey}`;
}

resolver.define('getHealth', async () => createHealthPayload());

resolver.define('getTeamworkGraphTeams', async () => getTeamworkGraphTeams());

resolver.define('getProjectContext', async ({ context }) => ({
  cloudId: context?.cloudId ?? null,
  projectKey: context?.extension?.project?.key ?? null,
  projectId: context?.extension?.project?.id ?? null
}));

resolver.define('listAccessibleProjects', async () => {
  try {
    const projects = new Map();
    let startAt = 0;
    let pages = 0;
    let isLast = false;
    while (!isLast && pages < 100) {
      const response = await api.asUser().requestJira(
        route`/rest/api/3/project/search?startAt=${startAt}&maxResults=100&orderBy=name`
      );
      if (!response?.ok) {
        return { projects: [], error: 'Jira projects could not be loaded. Check your project access.' };
      }
      const result = await response.json();
      const values = Array.isArray(result?.values) ? result.values : [];
      const previousCount = projects.size;
      values.forEach((project) => {
        if (project?.key && project?.name) projects.set(project.key, { key: project.key, name: project.name });
      });
      pages += 1;
      isLast = result?.isLast === true || values.length === 0 || projects.size === previousCount;
      if (!isLast) startAt += values.length;
    }
    return {
      projects: [...projects.values()].sort((a, b) => a.name.localeCompare(b.name)),
      total: projects.size,
      complete: isLast,
      error: !isLast ? 'The Jira project list is larger than the supported retrieval limit. Some projects may be missing.' : null
    };
  } catch {
    return { projects: [], error: 'Jira projects could not be loaded. Please try again.' };
  }
});

resolver.define('getCurrentIssue', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) return { issueKey: null, issue: null };
  if (!isValidJiraIssueKey(issueKey)) {
    return { issueKey: null, issue: null, error: 'The Jira issue context is invalid.' };
  }

  try {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,status,issuetype,assignee`
    );
    if (!response?.ok) {
      return { issueKey, issue: null, error: getIssueLoadError(response?.status) };
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      return { issueKey, issue: null, error: 'Jira returned an unreadable issue response.' };
    }
    const issue = normaliseJiraIssue(payload, issueKey);
    if (!issue) {
      return { issueKey, issue: null, error: 'Jira returned incomplete issue details.' };
    }
    return { issueKey, issue };
  } catch {
    return { issueKey, issue: null, error: 'Unable to contact Jira right now. Please try again.' };
  }
});

resolver.define('createFollowUpTask', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!isValidJiraIssueKey(issueKey)) {
    return { success: false, error: 'Open this action from a valid Jira issue.' };
  }

  const cloudId = context?.cloudId;
  if (!cloudId) return { success: false, error: 'The Jira workspace context is unavailable.' };
  const taskKeyStorage = `follow-up-task:${cloudId}:${issueKey}`;

  try {
    const existingTask = await kvs.get(taskKeyStorage);
    if (existingTask?.taskKey && isValidJiraIssueKey(existingTask.taskKey)) {
      return {
        success: true,
        taskKey: existingTask.taskKey,
        linked: existingTask.linked === true,
        existing: true,
        message: `Jira follow-up task ${existingTask.taskKey} already exists for ${issueKey}.`
      };
    }

    const sourceResponse = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=project`
    );
    if (!sourceResponse?.ok) {
      return { success: false, error: getIssueLoadError(sourceResponse?.status) };
    }
    const sourceIssue = await sourceResponse.json();
    const projectId = sourceIssue?.fields?.project?.id;
    if (!projectId) return { success: false, error: 'The Jira project could not be identified.' };

    const typesResponse = await api.asUser().requestJira(
      route`/rest/api/3/issuetype/project?projectId=${projectId}`
    );
    if (!typesResponse?.ok) {
      return { success: false, error: 'Could not check which task types are available in this Jira project.' };
    }
    const projectIssueTypes = await typesResponse.json();
    const taskType = Array.isArray(projectIssueTypes)
      ? projectIssueTypes.find((item) => item?.name?.toLowerCase() === 'task' && item?.id)
      : null;
    if (!taskType) {
      return { success: false, error: 'This Jira project does not have the standard Task issue type available.' };
    }

    const description = {
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: `Follow-up created from procurement review of Jira issue ${issueKey}.` }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Review the procurement concern recorded in the source Jira issue. Compare the relevant purchase order, invoice, delivery confirmation, goods-received note, approval trail and supplier correspondence. Record only quantities, amounts, currencies, units and dates supported by the available records. Identify missing or conflicting evidence, and distinguish potential exposure from confirmed loss. Do not assume that illustrative sample records are evidence for this case.' }] }
      ]
    };
    const createResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          project: { id: String(projectId) },
          issuetype: { id: String(taskType.id) },
          summary: `Procurement evidence follow-up for ${issueKey}`,
          description
        }
      })
    });
    if (!createResponse?.ok) {
      return { success: false, error: createResponse?.status === 403
        ? 'You do not have permission to create Jira tasks in this project.'
        : 'Jira could not create the follow-up task. Check that this project supports the Task issue type and try again.' };
    }
    const created = await createResponse.json();
    const taskKey = created?.key;
    if (!isValidJiraIssueKey(taskKey)) {
      return { success: false, error: 'Jira accepted the request but did not return a valid task reference.' };
    }

    let linked = false;
    try {
      const linkResponse = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: { name: 'Relates' },
          inwardIssue: { key: issueKey },
          outwardIssue: { key: taskKey }
        })
      });
      linked = linkResponse?.ok === true;
    } catch {
      linked = false;
    }
    try {
      await kvs.set(taskKeyStorage, { taskKey, linked, createdAt: new Date().toISOString() });
    } catch {
      // Jira task creation succeeded; return its key even if the idempotency record cannot be saved.
    }
    return {
      success: true,
      taskKey,
      linked,
      message: linked
        ? `Jira task ${taskKey} was created and linked to ${issueKey}.`
        : `Jira task ${taskKey} was created. Jira did not confirm the issue link; you can link it manually.`
    };
  } catch {
    return { success: false, error: 'Unable to create the Jira follow-up right now. Please try again.' };
  }
});

resolver.define('getEvidenceReview', async ({ context }) => {
  const key = getReviewKey(context);
  if (!key) return { reviewedEvidence: [], reviewCompleted: false, error: 'A valid Jira issue context is required.' };
  try {
    const saved = await kvs.get(key);
    return {
      reviewedEvidence: Array.isArray(saved?.reviewedEvidence)
        ? saved.reviewedEvidence.filter((id) => EVIDENCE_IDS.has(id))
        : [],
      reviewCompleted: saved?.reviewCompleted === true
    };
  } catch {
    return { reviewedEvidence: [], reviewCompleted: false, error: 'Saved review state is temporarily unavailable.' };
  }
});

resolver.define('saveEvidenceReview', async ({ payload, context }) => {
  const key = getReviewKey(context);
  if (!key) return { success: false, error: 'A valid Jira issue context is required.' };
  const submitted = Array.isArray(payload?.reviewedEvidence) ? payload.reviewedEvidence : [];
  const reviewedEvidence = [...new Set(submitted.filter((id) => EVIDENCE_IDS.has(id)))];
  const reviewCompleted = payload?.reviewCompleted === true && reviewedEvidence.length === EVIDENCE_IDS.size;
  try {
    await kvs.set(key, { reviewedEvidence, reviewCompleted, updatedAt: new Date().toISOString() });
    return { success: true, reviewedEvidence, reviewCompleted };
  } catch {
    return { success: false, error: 'Could not save review progress. Please try again.' };
  }
});


function getAnalysisKey(context) {
  const cloudId = context?.cloudId;
  const projectKey = context?.projectKey ?? context?.extension?.project?.key ?? context?.jira?.projectKey;
  if (!cloudId || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '')) return null;
  return `procurement-analysis:${cloudId}:${projectKey}`;
}

async function getAnalysisKeyForRequest(context, payload = {}) {
  const contextualProjectKey = context?.extension?.project?.key;
  const requestedProjectKey = payload?.projectKey;
  const projectKey = requestedProjectKey || contextualProjectKey || context?.jira?.projectKey || context?.projectKey;
  if (!context?.cloudId || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '')) return null;
  if (requestedProjectKey && requestedProjectKey !== contextualProjectKey) {
    try {
      const response = await api.asUser().requestJira(route`/rest/api/3/project/${requestedProjectKey}`);
      if (!response?.ok) return null;
    } catch {
      return null;
    }
  }
  return getAnalysisKey({ ...context, projectKey });
}

const FINDING_CHUNK_LIMIT = 18000;

function getSyntheticDemoAnalysis() {
  return analyseProcurementDatasets(demoProcurementFiles);
}
const FINDING_PAGE_SIZE = 100;

function compactAnalysisFinding(finding) {
  const safe = {
    id: String(finding?.id || ''),
    category: String(finding?.category || 'Procurement indicator'),
    title: String(finding?.title || finding?.category || 'Procurement indicator'),
    supplier: String(finding?.supplier || 'Unspecified supplier'),
    reference: String(finding?.reference || ''),
    severity: String(finding?.severity || 'Review'),
    evidence: finding?.evidence ?? {},
    supplierNames: Array.isArray(finding?.supplierNames) ? finding.supplierNames.slice(0, 200) : [String(finding?.supplier || 'Unspecified supplier')],
    affectedRecords: Math.max(1, Number(finding?.affectedRecords || finding?.evidenceRecords?.length || 1)),
    sourceFiles: Array.isArray(finding?.sourceFiles) ? finding.sourceFiles.slice(0, 100) : (finding?.sourceFile ? [finding.sourceFile] : []),
    evidenceRecordCount: Array.isArray(finding?.evidenceRecords) ? finding.evidenceRecords.length : 1,
    evidenceChunkCount: Number(finding?.evidenceChunkCount || 0),
    sourceDataset: finding?.sourceDataset || null,
    sourceFile: finding?.sourceFile || null,
    sourceRow: finding?.sourceRow ?? null,
    status: String(finding?.status || 'Needs verification')
  };
  if (JSON.stringify(safe.evidence).length > 2800) {
    safe.evidence = { evidenceSummary: JSON.stringify(safe.evidence).slice(0, 2700) + '…' };
  }
  return safe;
}

function makeFindingChunks(findings) {
  const chunks = [];
  let current = [];
  for (const raw of findings) {
    const item = compactAnalysisFinding(raw);
    const candidate = [...current, item];
    if (current.length && JSON.stringify(candidate).length > FINDING_CHUNK_LIMIT) {
      chunks.push(current);
      current = [item];
    } else {
      current = candidate;
    }
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function makeEvidenceChunks(records) {
  const chunks = [];
  let current = [];
  for (const record of records || []) {
    if (current.length >= 100) { chunks.push(current); current = []; }
    current.push(record);
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function readFindingPage(key, metadata, offset = 0, limit = FINDING_PAGE_SIZE) {
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  const size = Math.min(FINDING_PAGE_SIZE, Math.max(1, Math.floor(Number(limit) || FINDING_PAGE_SIZE)));
  const end = Math.min(metadata?.findingCount || 0, start + size);
  if (end <= start) return [];
  if (!Array.isArray(metadata?.findingChunks)) return (metadata?.analysis?.findings || []).slice(start, end);
  const descriptors = metadata.findingChunks;
  const relevant = descriptors.filter((item) => item.start < end && item.start + item.count > start);
  const loaded = await Promise.all(relevant.map((item) => kvs.get(`${key}:findings:${item.index}`)));
  const all = [];
  relevant.forEach((descriptor, index) => {
    const chunk = Array.isArray(loaded[index]) ? loaded[index] : [];
    all.push(...chunk.map((finding, row) => ({ finding, position: descriptor.start + row })));
  });
  return all.filter((item) => item.position >= start && item.position < end).sort((a, b) => a.position - b.position).map((item) => item.finding);
}

resolver.define('getProcurementAnalysis', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  if (!key) return { analysis: null, error: 'Open the app from a Jira project.' };
  try {
    const saved = await kvs.get(key);
    if (!saved?.analysis) return { analysis: null };
    const findings = await readFindingPage(key, saved, 0, FINDING_PAGE_SIZE);
    return { analysis: { ...saved.analysis, findings, findingCount: saved.findingCount ?? saved.analysis.findings?.length ?? 0, sourceTables: saved.sourceTables || {} } };
  } catch {
    return { analysis: null, error: 'Saved procurement analysis is temporarily unavailable.' };
  }
});

resolver.define('getProcurementAnalysisPage', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  if (!key) return { findings: [], error: 'Open the app from a Jira project.' };
  try {
    const saved = await kvs.get(key);
    if (!saved?.analysis) return { findings: [], total: 0 };
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const findings = saved.findingChunks
      ? await readFindingPage(key, saved, offset, payload?.limit)
      : (saved.analysis.findings || []).slice(offset, offset + FINDING_PAGE_SIZE);
    return { findings, offset, total: saved.findingCount ?? saved.analysis.findings?.length ?? 0 };
  } catch {
    return { findings: [], error: 'Additional procurement findings could not be loaded. Please try again.' };
  }
});

resolver.define('getProcurementDatasetPage', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const tableName = String(payload?.dataset || '');
  if (!key || !/^[a-z_]{1,40}$/.test(tableName)) return { rows: [], total: 0, error: 'A valid saved dataset is required.' };
  try {
    const saved = await kvs.get(key);
    const descriptors = saved?.sourceTables?.[tableName];
    if (!saved?.sourceVersion || !Array.isArray(descriptors)) return { rows: [], total: 0, message: 'No persisted company source table is available.' };
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const limit = Math.min(200, Math.max(1, Math.floor(Number(payload?.limit) || 100)));
    const total = descriptors.reduce((sum, item) => sum + item.count, 0);
    const end = Math.min(total, offset + limit);
    if (end <= offset) return { rows: [], total, offset };
    const relevant = descriptors.filter((item) => item.start < end && item.start + item.count > offset);
    const loaded = await Promise.all(relevant.map((item) => kvs.get(`${key}:source:${saved.sourceVersion}:${tableName}:${item.index}`)));
    const positioned = [];
    relevant.forEach((descriptor, index) => {
      const chunk = Array.isArray(loaded[index]) ? loaded[index] : [];
      chunk.forEach((row, rowIndex) => positioned.push({ row, position: descriptor.start + rowIndex }));
    });
    const rows = positioned.filter((item) => item.position >= offset && item.position < end)
      .sort((a, b) => a.position - b.position).map((item) => item.row);
    return { rows, total, offset, dataset: tableName };
  } catch {
    return { rows: [], total: 0, error: 'The persisted company dataset could not be loaded.' };
  }
});

resolver.define('getProcurementFindingEvidence', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const findingId = String(payload?.findingId || '');
  if (!key || !findingId) return { records: [], total: 0, error: 'A saved finding is required.' };
  try {
    const saved = await kvs.get(key);
    if (!saved?.analysis) return { records: [], total: 0 };
    const findings = await readFindingPage(key, saved, 0, FINDING_PAGE_SIZE);
    const finding = findings.find((item) => item.id === findingId);
    if (!finding) return { records: [], total: 0, error: 'The finding could not be found in this project.' };
    const total = Number(finding.evidenceRecordCount || 1);
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(payload?.limit) || 50)));
    if (!finding.evidenceChunkCount) return { records: [finding.evidence || {}].slice(offset, offset + limit), total };
    const firstChunk = Math.floor(offset / 100);
    const lastChunk = Math.floor(Math.max(offset, offset + limit - 1) / 100);
    const loaded = await Promise.all(Array.from({ length: lastChunk - firstChunk + 1 }, (_, index) => kvs.get(`${key}:evidence:${findingId}:${firstChunk + index}`)));
    const records = loaded.flatMap((chunk) => Array.isArray(chunk) ? chunk : []);
    return { records: records.slice(offset % 100, offset % 100 + limit), total, offset };
  } catch {
    return { records: [], total: 0, error: 'Supporting evidence could not be loaded. Please try again.' };
  }
});

resolver.define('saveProcurementSourceChunk', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const uploadId = String(payload?.uploadId || '');
  const dataset = String(payload?.dataset || '');
  const chunkIndex = Number(payload?.chunkIndex);
  const rows = payload?.rows;
  if (!key || !/^[a-zA-Z0-9_-]{8,80}$/.test(uploadId) || !/^[a-z_]{1,40}$/.test(dataset)
      || !Number.isInteger(chunkIndex) || chunkIndex < 0 || !Array.isArray(rows) || rows.length > 500) {
    return { success: false, error: 'The source data chunk is invalid.' };
  }
  if (JSON.stringify(rows).length > SOURCE_TABLE_CHUNK_LIMIT) return { success: false, error: 'A source data chunk is too large. Retry with smaller chunks.' };
  try {
    await kvs.set(`${key}:source:${uploadId}:${dataset}:${chunkIndex}`, rows);
    return { success: true, dataset, chunkIndex, rowCount: rows.length };
  } catch {
    return { success: false, error: 'Jira storage could not save this source data chunk. The upload was not activated.' };
  }
});

resolver.define('saveProcurementAnalysis', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const analysis = payload?.analysis;
  if (!key) return { success: false, error: 'Open the app from a valid Jira project.' };
  if (!analysis || !Array.isArray(analysis.findings) || !Array.isArray(analysis.suppliers) || !analysis.summary) {
    return { success: false, error: 'The submitted analysis is incomplete.' };
  }
  const severityRank = { High: 3, Medium: 2, Low: 1 };
  const orderedFindings = [...analysis.findings].sort((a, b) => (severityRank[b?.severity] || 0) - (severityRank[a?.severity] || 0));
  const evidenceChunksByFinding = new Map();
  for (const finding of orderedFindings) evidenceChunksByFinding.set(String(finding.id), makeEvidenceChunks(finding.evidenceRecords || []));
  const chunks = makeFindingChunks(orderedFindings.map((finding) => ({ ...finding, evidenceChunkCount: evidenceChunksByFinding.get(String(finding.id))?.length || 0 })));
  const descriptors = [];
  let start = 0;
  chunks.forEach((chunk, index) => {
    descriptors.push({ index, start, count: chunk.length });
    start += chunk.length;
  });
  const sourceUploadId = String(payload?.sourceUploadId || '');
  const sourceTableDescriptors = payload?.sourceTableDescriptors && typeof payload.sourceTableDescriptors === 'object'
    ? payload.sourceTableDescriptors
    : {};
  const sourceVersion = /^[a-zA-Z0-9_-]{8,80}$/.test(sourceUploadId) ? sourceUploadId : null;
  for (const [tableName, tableChunks] of Object.entries(sourceTableDescriptors)) {
    if (!/^[a-z_]{1,40}$/.test(tableName) || !Array.isArray(tableChunks)
        || tableChunks.some((item) => !Number.isInteger(item?.index) || item.index < 0
          || !Number.isInteger(item?.start) || item.start < 0
          || !Number.isInteger(item?.count) || item.count < 0)) {
      return { success: false, error: 'The source table manifest is invalid.' };
    }
  }
  const compactAnalysis = { ...analysis };
  delete compactAnalysis.canonicalTables;
  const compact = {
    ...compactAnalysis,
    findings: [],
    findingCount: orderedFindings.length,
    suppliers: analysis.suppliers.slice(0, 100),
    datasets: Array.isArray(analysis.datasets) ? analysis.datasets.slice(0, 20) : []
  };
  if (JSON.stringify(compact).length > 20000) return { success: false, error: 'The dataset summary is too large to save. Reduce the number of files or columns and try again.' };
  try {
    for (let index = 0; index < chunks.length; index += 20) {
      await Promise.all(chunks.slice(index, index + 20).map((chunk, offset) =>
        kvs.set(`${key}:findings:${index + offset}`, chunk)
      ));
    }
    const evidenceWrites = [];
    for (const [findingId, evidenceChunks] of evidenceChunksByFinding.entries()) evidenceChunks.forEach((chunk, index) => evidenceWrites.push({ findingId, index, chunk }));
    for (let index = 0; index < evidenceWrites.length; index += 20) {
      await Promise.all(evidenceWrites.slice(index, index + 20).map(({ findingId, index: chunkIndex, chunk }) =>
        kvs.set(`${key}:evidence:${findingId}:${chunkIndex}`, chunk)
      ));
    }
    const metadata = {
      analysis: compact,
      findingCount: orderedFindings.length,
      findingChunks: descriptors,
      sourceVersion,
      sourceTables: sourceTableDescriptors,
      updatedAt: new Date().toISOString()
    };
    await kvs.set(key, metadata);
    const firstPage = await readFindingPage(key, metadata, 0, FINDING_PAGE_SIZE);
    return { success: true, analysis: { ...compact, findings: firstPage, findingCount: orderedFindings.length, sourceTables: sourceTableDescriptors } };
  } catch {
    return { success: false, error: 'Could not save all procurement findings to Jira storage. Try a smaller dataset.' };
  }
});

export async function createConsolidatedProcurementInvestigation(payload, context) {
  const isDemo = String(payload?.workspace || '').toLowerCase() === 'demo';
  const projectKey = context?.extension?.project?.key || payload?.projectKey;
  const analysisKey = await getAnalysisKeyForRequest(context, { ...payload, projectKey });
  if (!analysisKey || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '')) {
    return { success: false, error: 'Open Seepsight from a valid Jira project before creating an investigation.' };
  }
  let idempotencyKey = null;
  let analysisId = '';
  let findingCount = 0;
  let createdIssueKey = null;
  try {
    const saved = isDemo ? null : await kvs.get(analysisKey);
    const analysis = isDemo ? getSyntheticDemoAnalysis() : saved?.analysis;
    if (!analysis) return { success: false, error: 'No saved Company procurement analysis exists in this Jira project.' };
    analysisId = isDemo ? 'synthetic-demo-v1' : String(analysis.analysedAt || saved.updatedAt || '');
    if (!analysisId || String(payload?.analysisId || '') !== analysisId) {
      return { success: false, error: 'The displayed analysis is out of date. Refresh the workspace and try again.' };
    }
    const totalFindings = Number(isDemo ? analysis.findings?.length : (saved.findingCount ?? analysis.findings?.length ?? 0));
    findingCount = totalFindings;
    if (!Number.isInteger(totalFindings) || totalFindings < 1) {
      return { success: false, error: 'There are no saved Company findings to investigate.' };
    }
    const cloudId = context?.cloudId || context?.context?.cloudId;
    idempotencyKey = cloudId
      ? `procurement-investigation:${cloudId}:${projectKey}:${isDemo ? 'demo:' : 'company:'}${analysisId}`
      : null;
    if (idempotencyKey) {
      const existing = await kvs.get(idempotencyKey);
      if (existing?.issueKey && /^[A-Z][A-Z0-9_]{0,9}-\d+$/.test(existing.issueKey)) {
        return { success: true, issueKey: existing.issueKey, existing: true, findingCount: totalFindings, message: `This analysis is already consolidated in ${existing.issueKey}.` };
      }
      if (existing?.status === 'creating') {
        return { success: false, error: 'The consolidated investigation is already being created. Refresh Jira in a moment before retrying.' };
      }
      await kvs.set(idempotencyKey, { status: 'creating', analysisId, startedAt: new Date().toISOString() });
    }

    const findings = [];
    if (isDemo) {
      findings.push(...(analysis.findings || []));
    } else {
      for (let offset = 0; offset < totalFindings; offset += FINDING_PAGE_SIZE) {
        const page = await readFindingPage(analysisKey, saved, offset, FINDING_PAGE_SIZE);
        findings.push(...page);
      }
    }
    if (findings.length !== totalFindings) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: 'Not all saved findings could be loaded. No Jira issue was created; refresh and retry.' };
    }

    const projectResponse = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
    if (!projectResponse.ok) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: 'Could not verify the Jira project or your permissions.' };
    }
    const jiraProject = await projectResponse.json();
    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issuetype/project?projectId=${jiraProject.id}`);
    if (!typesResponse.ok) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: 'Could not load Jira issue types for this project.' };
    }
    const types = await typesResponse.json();
    const taskType = Array.isArray(types) ? types.find((item) => item?.name?.toLowerCase() === 'task' && item?.id) : null;
    if (!taskType) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: 'The Jira project does not have the Task issue type.' };
    }

    const severityCounts = findings.reduce((counts, finding) => {
      const severity = String(finding.severity || 'Unrated');
      counts[severity] = (counts[severity] || 0) + 1;
      return counts;
    }, {});
    const workspaceLabel = isDemo ? 'DEMO — SYNTHETIC SAMPLE DATA — NOT COMPANY EVIDENCE' : 'COMPANY — SAVED UPLOADED DATA';
    const content = [
      { type: 'paragraph', content: [{ type: 'text', text: `Consolidated Seepsight procurement investigation · ${workspaceLabel}. This issue contains every finding from one ${isDemo ? 'synthetic Demo' : 'saved Company'} analysis. ${isDemo ? 'All suppliers, records and values are illustrative only and must not be treated as real company evidence.' : 'Indicators require human verification and are not confirmed losses or proof of misconduct.'}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Workspace: ${isDemo ? 'DEMO (synthetic)' : 'COMPANY'} | Analysis reference: ${analysisId} | Total findings: ${totalFindings} | Severity distribution: ${Object.entries(severityCounts).map(([level, count]) => `${level}: ${count}`).join(', ')}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Datasets reviewed: ${(analysis.datasets || []).map((item) => item.label || item.type || item.name).filter(Boolean).join(', ') || (isDemo ? 'Synthetic Seepsight demo datasets' : 'See Seepsight analysis')}` }] }
    ];
    findings.forEach((finding, index) => {
      const suppliers = Array.isArray(finding.supplierNames) ? finding.supplierNames.join(', ') : String(finding.supplier || 'Unspecified');
      const sourceFiles = Array.isArray(finding.sourceFiles) ? finding.sourceFiles.join(', ') : String(finding.sourceFile || 'Not specified');
      const evidence = JSON.stringify(finding.evidence || {});
      const details = [
        `${index + 1}. ${finding.id || 'Finding'} — ${finding.category || 'Procurement indicator'}`,
        String(finding.title || ''),
        `Severity: ${finding.severity || 'Unrated'}`,
        `Affected records: ${Number(finding.affectedRecords || finding.evidenceRecordCount || 1)}`,
        `Suppliers: ${suppliers || 'Unspecified'}`,
        `Reference: ${finding.reference || 'Not supplied'}`,
        `Source files: ${sourceFiles}`,
        `Evidence summary: ${evidence.slice(0, 1400)}`
      ].filter(Boolean).join(' | ');
      content.push({ type: 'paragraph', content: [{ type: 'text', text: details }] });
    });
    content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Investigation guidance: assign this issue to the responsible reviewer, validate each finding against source purchase orders, invoices, receipts, approvals and supplier records, document the outcome, and distinguish potential exposure from confirmed loss.' }] });

    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          project: { id: String(jiraProject.id) },
          issuetype: { id: String(taskType.id) },
          summary: `${isDemo ? '[DEMO] ' : ''}Seepsight consolidated procurement investigation · ${totalFindings} finding(s)`.slice(0, 250),
          description: { type: 'doc', version: 1, content }
        }
      })
    });
    if (!createdResponse.ok) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira issues in this project.' : 'Jira could not create the consolidated investigation.' };
    }
    const created = await createdResponse.json();
    if (!created?.key || !/^[A-Z][A-Z0-9_]{0,9}-\d+$/.test(created.key)) {
      if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'failed', analysisId });
      return { success: false, error: 'Jira did not return a valid investigation issue reference.' };
    }
    createdIssueKey = created.key;
    if (idempotencyKey) await kvs.set(idempotencyKey, { status: 'created', issueKey: created.key, analysisId, findingCount: totalFindings, createdAt: new Date().toISOString() });
    return { success: true, issueKey: created.key, findingCount: totalFindings, message: `All ${totalFindings} ${isDemo ? 'Demo ' : ''}findings were consolidated into ${created.key}.` };
  } catch {
    if (idempotencyKey) {
      try {
        await kvs.set(idempotencyKey, createdIssueKey
          ? { status: 'created', issueKey: createdIssueKey, analysisId, findingCount, createdAt: new Date().toISOString() }
          : { status: 'failed', analysisId });
      } catch { /* Preserve the primary Jira result if the idempotency marker cannot be updated. */ }
    }
    if (createdIssueKey) return { success: true, issueKey: createdIssueKey, findingCount, message: `All ${findingCount} ${isDemo ? 'Demo ' : ''}findings were consolidated into ${createdIssueKey}.` };
    return { success: false, error: 'The consolidated Jira investigation could not be created. Refresh the workspace and try again.' };
  }
}

resolver.define('createConsolidatedInvestigation', async ({ payload, context }) =>
  createConsolidatedProcurementInvestigation(payload, context)
);

resolver.define('createFindingIssue', async () => ({
  success: false,
  error: 'Individual finding issues are disabled. Use the consolidated Company investigation action instead.'
}));


async function getRovoProjectContext(payload, context) {
  const appContext = payload?.context || context || {};
  const projectKey = appContext?.extension?.project?.key ?? payload?.projectKey ?? appContext?.jira?.projectKey ?? appContext?.project?.key ?? appContext?.projectKey ?? null;
  const cloudId = appContext?.cloudId ?? context?.cloudId ?? payload?.context?.cloudId ?? null;
  return {
    key: await getAnalysisKeyForRequest({ ...appContext, cloudId }, { projectKey }),
    cloudId,
    projectKey
  };
}


export async function getTeamworkGraphTeams() {
  try {
    // The persisted "Seepsight TeamGraph" query requires the current user's
    // ARI as its $me parameter. Resolve it from Jira rather than assuming it.
    const userResponse = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (!userResponse?.ok) {
      return { teams: [], error: 'Could not identify the signed-in Jira user. Check that the app has Jira user-read access, then retry.' };
    }
    const currentUser = await userResponse.json();
    if (!currentUser?.accountId) {
      return { teams: [], error: 'Jira did not return the signed-in user account ID required by Teamwork Graph.' };
    }
    const userAri = `ari:cloud:identity::user/${currentUser.accountId}`;
    const response = await api.asUser().requestTeamworkGraph(TEAMWORK_GRAPH_QUERY, {
      queryKey: TEAMWORK_GRAPH_QUERY_KEY,
      queryParams: { me: userAri }
    });
    if (!response?.ok) {
      if (response?.status === 401 || response?.status === 403) {
        return { teams: [], error: 'Teamwork Graph access is not authorised for this Jira user or installation. Ask a Jira administrator to review the app permissions and consent, then refresh.' };
      }
      return { teams: [], error: 'Teamwork Graph could not be reached (HTTP ' + String(response?.status || 'unknown') + '). Check Atlassian availability and retry.' };
    }
    const payload = await response.json();
    if (Array.isArray(payload?.errors) && payload.errors.length) {
      const messages = payload.errors.map((item) => item?.message).filter(Boolean);
      console.error('Teamwork Graph query errors:', JSON.stringify(payload.errors));
      return {
        teams: [],
        error: messages.length
          ? `Atlassian rejected the Teamwork Graph query: ${messages[0]}`
          : 'Atlassian rejected the Teamwork Graph query. Check the app scopes and signed-in user permissions.'
      };
    }
    const edges = payload?.data?.customQuery?.edges;
    const teams = (Array.isArray(edges) ? edges : []).flatMap((edge) => edge?.node?.columns || [])
      .filter((column) => column?.key === 'teams')
      .flatMap((column) => column?.value?.nodes || [])
      .map((node) => node?.data)
      .filter((team) => team?.__typename === 'AtlassianTeam' && (team.displayName || team.id));
    const unique = [...new Map(teams.map((team) => [team.id || team.displayName, team])).values()];
    return { teams: unique.map((team) => ({ id: team.id || null, displayName: team.displayName || 'Atlassian team' })) };
  } catch {
    return { teams: [], error: 'Teamwork Graph is not available for this installation yet. Confirm administrator consent, then retry.' };
  }
}

export async function getProcurementSummary(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  if (!project.key) return { error: 'The Jira workspace or project key was not supplied. Retry with the current Jira project key.' };
  try {
    const isDemo = String(payload?.workspace || '').toLowerCase() === 'demo';
    const saved = isDemo ? null : await kvs.get(project.key);
    const analysis = isDemo ? getSyntheticDemoAnalysis() : saved?.analysis;
    if (!analysis) return { message: 'No procurement analysis has been uploaded to this Jira project yet.' };
    const findings = isDemo ? analysis.findings : await readFindingPage(project.key, saved, 0, 100);
    const priorityRank = { High: 3, Medium: 2, Low: 1 };
    findings.sort((a, b) => (priorityRank[b.severity] || 0) - (priorityRank[a.severity] || 0));
    return {
      project: project.projectKey,
      workspace: isDemo ? 'demo' : 'company',
      dataLabel: isDemo ? 'SYNTHETIC DEMO DATA — NOT COMPANY DATA' : 'COMPANY UPLOADED DATA',
      summary: analysis.summary,
      datasetCount: analysis.datasetCount ?? analysis.datasets?.length ?? 0,
      datasets: (analysis.datasets || []).map((item) => ({ name: item.name, type: item.type, rows: item.rows })),
      totalFindings: isDemo ? analysis.findings.length : (saved.findingCount ?? analysis.findings?.length ?? 0),
      priorityFindings: findings.slice(0, 10),
      warnings: (analysis.warnings || []).slice(0, 20),
      disclaimer: isDemo ? 'Synthetic demonstration records only. Indicators require human verification and are not confirmed losses or proof of misconduct.' : (analysis.disclaimer || 'Indicators require human verification; they are not confirmed losses or proof of misconduct.')
    };
  } catch {
    return { error: 'The saved procurement analysis could not be read from Jira storage.' };
  }
}

export async function searchProcurementFindings(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  if (!project.key) return { error: 'The Jira workspace or project key was not supplied. Retry with the current Jira project key.' };
  try {
    const isDemo = String(payload?.workspace || '').toLowerCase() === 'demo';
    const saved = isDemo ? null : await kvs.get(project.key);
    const analysis = isDemo ? getSyntheticDemoAnalysis() : saved?.analysis;
    if (!analysis) return { findings: [], total: 0, message: 'No procurement analysis is saved in this Jira project.' };
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(payload?.limit) || 25)));
    const query = String(payload?.query || '').trim().toLowerCase();
    const severity = String(payload?.severity || '').trim().toLowerCase();
    const findings = isDemo ? analysis.findings.slice(offset, offset + limit) : await readFindingPage(project.key, saved, offset, limit);
    const filtered = findings.filter((finding) => {
      const matchesSeverity = !severity || String(finding.severity || '').toLowerCase() === severity;
      const searchable = [finding.id, finding.title, finding.category, finding.supplier, finding.reference, JSON.stringify(finding.evidence || {})].join(' ').toLowerCase();
      return matchesSeverity && (!query || searchable.includes(query));
    });
    const total = isDemo ? analysis.findings.length : (saved.findingCount ?? analysis.findings?.length ?? 0);
    return { workspace: isDemo ? 'demo' : 'company', dataLabel: isDemo ? 'SYNTHETIC DEMO DATA — NOT COMPANY DATA' : 'COMPANY UPLOADED DATA', findings: filtered, offset, nextOffset: offset + findings.length, total, hasMore: offset + findings.length < total };
  } catch {
    return { findings: [], error: 'Procurement findings could not be retrieved.' };
  }
}

export async function createProcurementInvestigation(payload, context) {
  if (String(payload?.workspace || '').toLowerCase() === 'demo') return { success: false, error: 'Demo findings are synthetic. Jira investigations can only be created from findings in the company workspace.' };
  const project = await getRovoProjectContext(payload, context);
  const findingId = String(payload?.findingId || '').trim();
  if (!project.key || !/^[A-Z][A-Z0-9_]{0,9}$/.test(project.projectKey || '') || !findingId) {
    return { success: false, error: 'A valid Jira project and finding reference are required.' };
  }
  const investigationKey = project.cloudId
    ? `procurement-investigation:${project.cloudId}:${project.projectKey}:${findingId}`
    : null;
  try {
    if (investigationKey) {
      const existing = await kvs.get(investigationKey);
      if (existing?.issueKey && isValidJiraIssueKey(existing.issueKey)) {
        return { success: true, issueKey: existing.issueKey, findingId, existing: true, message: `Investigation ${existing.issueKey} already exists for ${findingId}.` };
      }
    }
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { success: false, error: 'No procurement analysis is saved in this Jira project.' };
    let finding = null;
    const descriptors = saved.findingChunks || [];
    for (let index = 0; index < descriptors.length && !finding; index += 20) {
      const batch = await Promise.all(descriptors.slice(index, index + 20).map((item) => kvs.get(`${project.key}:findings:${item.index}`)));
      for (const chunk of batch) {
        finding = (Array.isArray(chunk) ? chunk : []).find((item) => item.id === findingId) || null;
        if (finding) break;
      }
    }
    if (!finding && !saved.findingChunks) finding = (saved.analysis.findings || []).find((item) => item.id === findingId) || null;
    if (!finding) return { success: false, error: 'That finding reference was not found in the saved analysis.' };

    const projectResponse = await api.asUser().requestJira(route`/rest/api/3/project/${project.projectKey}`);
    if (!projectResponse.ok) return { success: false, error: 'Could not verify the Jira project or your permissions.' };
    const jiraProject = await projectResponse.json();
    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issuetype/project?projectId=${jiraProject.id}`);
    if (!typesResponse.ok) return { success: false, error: 'Could not load Jira issue types for this project.' };
    const types = await typesResponse.json();
    const taskType = Array.isArray(types) ? types.find((item) => item?.name?.toLowerCase() === 'task' && item?.id) : null;
    if (!taskType) return { success: false, error: 'The Jira project does not have the Task issue type.' };
    const description = { type: 'doc', version: 1, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Seepsight procurement indicator created for human investigation. This is not a confirmed loss or proof of misconduct.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Finding: ${finding.id} | Category: ${finding.category} | Severity: ${finding.severity} | Affected records: ${finding.affectedRecords || finding.evidenceRecordCount || 1} | Suppliers: ${(finding.supplierNames || [finding.supplier]).join(', ')} | Source files: ${(finding.sourceFiles || []).join(', ')}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Representative evidence: ${JSON.stringify(finding.evidence || {})}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Open the Seepsight finding to review the complete supporting-record register, including source file and row references.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Reviewer action: verify the source purchase order, invoice, receipt, approval and supplier records. Record missing evidence and distinguish potential exposure from confirmed loss.' }] }
    ] };
    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { id: String(jiraProject.id) }, issuetype: { id: String(taskType.id) }, summary: `Seepsight investigation: ${finding.title || finding.category}`.slice(0, 250), description } })
    });
    if (!createdResponse.ok) return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira tasks in this project.' : 'Jira could not create the investigation task.' };
    const created = await createdResponse.json();
    if (investigationKey && isValidJiraIssueKey(created.key)) {
      try { await kvs.set(investigationKey, { issueKey: created.key, createdAt: new Date().toISOString() }); } catch { /* Jira issue creation remains successful if the idempotency record cannot be stored. */ }
    }
    return { success: true, issueKey: created.key, findingId, message: `Investigation ${created.key} created for ${findingId}.` };
  } catch {
    return { success: false, error: 'The Jira investigation could not be created. Please try again.' };
  }
}

export const handler = resolver.getDefinitions();
