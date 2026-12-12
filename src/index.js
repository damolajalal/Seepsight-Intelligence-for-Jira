import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createHealthPayload } from './health-status.mjs';
import { getEvidenceChunkWindow } from './evidence-pagination.mjs';
import { filterProcurementFindings } from './procurement-search.mjs';
import {
  getIssueLoadError,
  isValidJiraIssueKey,
  normaliseJiraIssue
} from './jira-issue.mjs';

const resolver = new Resolver();
const EVIDENCE_IDS = new Set(['purchase-order', 'delivery-confirmation', 'goods-received-note']);

function getReviewKey(context) {
  const cloudId = context?.cloudId;
  const issueKey = context?.extension?.issue?.key;
  if (!cloudId || !isValidJiraIssueKey(issueKey)) return null;
  return `evidence-review:${cloudId}:${issueKey}`;
}

resolver.define('getHealth', async () => createHealthPayload());

resolver.define('getProjectContext', async ({ payload, context }) => ({
  cloudId: context?.cloudId ?? null,
  projectKey: context?.extension?.project?.key ?? payload?.projectKey ?? null,
  projectId: context?.extension?.project?.id ?? null
}));

resolver.define('listAccessibleProjects', async () => {
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/project/search?startAt=0&maxResults=100&orderBy=name`);
    if (!response?.ok) return { projects: [], error: 'Jira projects could not be loaded. Check your project access.' };
    const result = await response.json();
    const projects = Array.isArray(result?.values) ? result.values : [];
    return { projects: projects.filter((project) => project?.key && project?.name).map((project) => ({ key: project.key, name: project.name, id: project.id })) };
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


function getAnalysisKey(context, payload = {}) {
  const cloudId = context?.cloudId;
  const projectKey = context?.extension?.project?.key ?? payload?.projectKey ?? context?.jira?.projectKey ?? context?.projectKey;
  if (!cloudId || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '')) return null;
  return `procurement-analysis:${cloudId}:${projectKey}`;
}

async function getAnalysisKeyForRequest(context, payload = {}) {
  const contextualProjectKey = context?.extension?.project?.key;
  const requestedProjectKey = payload?.projectKey;
  if (!contextualProjectKey && requestedProjectKey) {
    if (!/^[A-Z][A-Z0-9_]{0,9}$/.test(requestedProjectKey)) return null;
    try {
      const response = await api.asUser().requestJira(route`/rest/api/3/project/${requestedProjectKey}`);
      if (!response?.ok) return null;
    } catch {
      return null;
    }
  }
  return getAnalysisKey(context, payload);
}

const FINDING_CHUNK_LIMIT = 18000;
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
    evidenceRecordCount: Number.isFinite(Number(finding?.evidenceRecordCount)) ? Number(finding.evidenceRecordCount) : (Array.isArray(finding?.evidenceRecords) ? finding.evidenceRecords.length : 1),
    evidenceChunkCount: Number(finding?.evidenceChunkCount || 0),
    evidenceChunkSizes: Array.isArray(finding?.evidenceChunkSizes) ? finding.evidenceChunkSizes.map((size) => Math.max(0, Math.min(100, Math.floor(Number(size) || 0)))) : [],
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
  const findingsPrefix = metadata.findingsUploadId ? `${key}:uploads:${metadata.findingsUploadId}:findings:` : `${key}:findings:`;
  const loaded = await Promise.all(relevant.map((item) => kvs.get(`${findingsPrefix}${item.index}`)));
  const all = [];
  relevant.forEach((descriptor, index) => {
    const chunk = Array.isArray(loaded[index]) ? loaded[index] : [];
    all.push(...chunk.map((finding, row) => ({ finding, position: descriptor.start + row })));
  });
  return all.filter((item) => item.position >= start && item.position < end).sort((a, b) => a.position - b.position).map((item) => item.finding);
}

async function readFindingById(key, metadata, findingId) {
  if (!Array.isArray(metadata?.findingChunks)) {
    return (metadata?.analysis?.findings || []).find((finding) => finding.id === findingId) || null;
  }
  const findingsPrefix = metadata.findingsUploadId
    ? `${key}:uploads:${metadata.findingsUploadId}:findings:`
    : `${key}:findings:`;
  const descriptors = metadata.findingChunks;
  for (let index = 0; index < descriptors.length; index += 20) {
    const batch = await Promise.all(descriptors.slice(index, index + 20).map((item) =>
      kvs.get(`${findingsPrefix}${item.index}`)
    ));
    for (const chunk of batch) {
      const finding = (Array.isArray(chunk) ? chunk : []).find((item) => item.id === findingId);
      if (finding) return finding;
    }
  }
  return null;
}

resolver.define('getProcurementAnalysis', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  if (!key) return { analysis: null, error: 'Open the app from a Jira project.' };
  try {
    const saved = await kvs.get(key);
    if (!saved?.analysis) return { analysis: null };
    const findings = await readFindingPage(key, saved, 0, FINDING_PAGE_SIZE);
    return { analysis: { ...saved.analysis, findings, findingCount: saved.findingCount ?? saved.analysis.findings?.length ?? 0 } };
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

resolver.define('getProcurementFindingEvidence', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const findingId = String(payload?.findingId || '');
  if (!key || !findingId) return { records: [], total: 0, error: 'A saved finding is required.' };
  try {
    const saved = await kvs.get(key);
    if (!saved?.analysis) return { records: [], total: 0 };
    const finding = await readFindingById(key, saved, findingId);
    if (!finding) return { records: [], total: 0, error: 'The finding could not be found in this project.' };
    const total = Number(finding.evidenceRecordCount || 1);
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(payload?.limit) || 50)));
    if (!finding.evidenceChunkCount) return { records: [finding.evidence || {}].slice(offset, offset + limit), total };
    const chunkSizes = Array.isArray(finding.evidenceChunkSizes) && finding.evidenceChunkSizes.length
      ? finding.evidenceChunkSizes
      : Array.from({ length: Number(finding.evidenceChunkCount) || 0 }, (_, index) => index === Number(finding.evidenceChunkCount) - 1 ? Math.max(0, total - index * 100) : 100);
    const window = getEvidenceChunkWindow(chunkSizes, offset, limit);
    if (!window) return { records: [], total, offset };
    const { firstChunk, lastChunk, skip } = window;
    const evidencePrefix = saved.evidenceUploadId ? `${key}:evidence:${saved.evidenceUploadId}:` : `${key}:evidence:`;
    const loaded = await Promise.all(Array.from({ length: lastChunk - firstChunk + 1 }, (_, index) => kvs.get(`${evidencePrefix}${findingId}:${firstChunk + index}`)));
    const records = loaded.flatMap((chunk) => Array.isArray(chunk) ? chunk : []);
    return { records: records.slice(skip, skip + limit), total, offset };
  } catch {
    return { records: [], total: 0, error: 'Supporting evidence could not be loaded. Please try again.' };
  }
});

resolver.define('saveProcurementEvidenceChunk', async ({ payload, context }) => {
  const key = await getAnalysisKeyForRequest(context, payload);
  const findingId = String(payload?.findingId || '');
  const uploadId = String(payload?.uploadId || '');
  const chunkIndex = Number(payload?.chunkIndex);
  const records = payload?.records;
  if (!key || !/^upload-[A-Za-z0-9_-]{1,80}$/.test(uploadId) || !/^MULTI-[A-Za-z0-9_-]{1,80}$/.test(findingId)
    || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 10000
    || !Array.isArray(records) || records.length > 100
    || records.some((record) => !record || typeof record !== 'object' || Array.isArray(record))
    || JSON.stringify(records).length * 2 > 200 * 1024) {
    return { success: false, error: 'The supporting evidence chunk is invalid.' };
  }
  try {
    await kvs.set(`${key}:evidence:${uploadId}:${findingId}:${chunkIndex}`, records);
    return { success: true, findingId, chunkIndex, count: records.length };
  } catch {
    return { success: false, error: 'Jira could not store a supporting evidence chunk. Please retry the upload.' };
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
  const chunks = makeFindingChunks(orderedFindings.map((finding) => ({
    ...finding,
    evidenceRecordCount: Number.isFinite(Number(finding.evidenceRecordCount)) ? Number(finding.evidenceRecordCount) : (finding.evidenceRecords || []).length,
    evidenceChunkCount: evidenceChunksByFinding.get(String(finding.id))?.length || Math.max(0, Math.floor(Number(finding.evidenceChunkCount) || 0))
  })));
  const descriptors = [];
  let start = 0;
  chunks.forEach((chunk, index) => {
    descriptors.push({ index, start, count: chunk.length });
    start += chunk.length;
  });
  const compact = {
    ...analysis,
    findings: [],
    findingCount: orderedFindings.length,
    suppliers: analysis.suppliers.slice(0, 100),
    datasets: Array.isArray(analysis.datasets) ? analysis.datasets.slice(0, 20) : []
  };
  if (JSON.stringify(compact).length > 20000) return { success: false, error: 'The dataset summary is too large to save. Reduce the number of files or columns and try again.' };
  try {
    for (let index = 0; index < chunks.length; index += 20) {
      await Promise.all(chunks.slice(index, index + 20).map((chunk, offset) =>
        kvs.set(`${key}:${/^upload-[A-Za-z0-9_-]{1,80}$/.test(String(analysis.evidenceUploadId || '')) ? `uploads:${analysis.evidenceUploadId}:findings:` : 'findings:'}${index + offset}`, chunk)
      ));
    }
    const evidenceWrites = [];
    for (const [findingId, evidenceChunks] of evidenceChunksByFinding.entries()) evidenceChunks.forEach((chunk, index) => evidenceWrites.push({ findingId, index, chunk }));
    for (let index = 0; index < evidenceWrites.length; index += 20) {
      await Promise.all(evidenceWrites.slice(index, index + 20).map(({ findingId, index: chunkIndex, chunk }) =>
        kvs.set(`${key}:${/^upload-[A-Za-z0-9_-]{1,80}$/.test(String(analysis.evidenceUploadId || '')) ? `evidence:${analysis.evidenceUploadId}:` : 'evidence:'}${findingId}:${chunkIndex}`, chunk)
      ));
    }
    const uploadId = /^upload-[A-Za-z0-9_-]{1,80}$/.test(String(analysis.evidenceUploadId || '')) ? analysis.evidenceUploadId : null;
    const metadata = { analysis: compact, evidenceUploadId: uploadId, findingsUploadId: uploadId, findingCount: orderedFindings.length, findingChunks: descriptors, updatedAt: new Date().toISOString() };
    await kvs.set(key, metadata);
    // The metadata write is the commit point. Do not perform a fallible storage read
    // after switching the active pointer: a read failure must not report a failed
    // upload after the new analysis has already replaced the previous one.
    const firstPage = chunks.flat().slice(0, FINDING_PAGE_SIZE);
    return { success: true, analysis: { ...compact, findings: firstPage, findingCount: orderedFindings.length } };
  } catch {
    return { success: false, error: 'Could not save all procurement findings to Jira storage. Try a smaller dataset.' };
  }
});

resolver.define('createFindingIssue', async ({ payload, context }) => {
  const projectKey = context?.extension?.project?.key ?? payload?.projectKey;
  const analysisKey = await getAnalysisKeyForRequest(context, payload);
  const findingId = String(payload?.finding?.id || '').trim();
  if (!analysisKey || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '') || !findingId) {
    return { success: false, error: 'A valid project and saved procurement finding are required.' };
  }
  try {
    const saved = await kvs.get(analysisKey);
    if (!saved?.analysis) return { success: false, error: 'Upload a company procurement analysis before creating an investigation.' };
    const finding = await readFindingById(analysisKey, saved, findingId);
    if (!finding) return { success: false, error: 'That finding is not part of the latest saved company analysis.' };
    const cloudId = context?.cloudId;
    const idempotencyKey = cloudId ? `procurement-investigation:${cloudId}:${projectKey}:${findingId}` : null;
    if (idempotencyKey) {
      const existing = await kvs.get(idempotencyKey);
      if (existing?.issueKey && isValidJiraIssueKey(existing.issueKey)) {
        return { success: true, issueKey: existing.issueKey, findingId, existing: true, message: `Investigation ${existing.issueKey} already exists for ${findingId}.` };
      }
    }
    const projectResponse = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`);
    if (!projectResponse.ok) return { success: false, error: 'Could not verify the Jira project.' };
    const project = await projectResponse.json();
    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issuetype/project?projectId=${project.id}`);
    if (!typesResponse.ok) return { success: false, error: 'Could not load Jira issue types for this project.' };
    const types = await typesResponse.json();
    const taskType = Array.isArray(types) ? types.find((item) => item?.name?.toLowerCase() === 'task' && item?.id) : null;
    if (!taskType) return { success: false, error: 'The Jira project does not have the Task issue type.' };
    const evidenceText = JSON.stringify(finding.evidence || {});
    const description = { type: 'doc', version: 1, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Seepsight procurement indicator generated from the latest uploaded project analysis. This is an indicator for human verification, not a confirmed loss or misconduct finding.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Finding: ${finding.id} | Category: ${finding.category} | Severity: ${finding.severity || 'Unrated'} | Affected records: ${finding.affectedRecords || finding.evidenceRecordCount || 1} | Suppliers: ${(finding.supplierNames || [finding.supplier || 'Unspecified']).join(', ')} | Source files: ${(finding.sourceFiles || []).join(', ')}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Representative evidence: ${evidenceText}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'The full affected-record register is retained in the Seepsight finding evidence view, including source file and row references.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Reviewer action: verify the signed purchase order, invoice, delivery confirmation, goods-received note and approved price schedule. Record missing evidence and distinguish potential exposure from confirmed loss.' }] }
    ] };
    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { id: String(project.id) }, issuetype: { id: String(taskType.id) }, summary: `Seepsight: ${finding.title || finding.category}`.slice(0, 250), description } })
    });
    if (!createdResponse.ok) return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira issues in this project.' : 'Jira could not create this investigation issue.' };
    const created = await createdResponse.json();
    if (idempotencyKey && isValidJiraIssueKey(created.key)) {
      try { await kvs.set(idempotencyKey, { issueKey: created.key, createdAt: new Date().toISOString() }); } catch { /* Jira issue creation remains successful if the idempotency record cannot be stored. */ }
    }
    return { success: true, issueKey: created.key, findingId, message: `Investigation ${created.key} created in ${projectKey}.` };
  } catch {
    return { success: false, error: 'Jira investigation creation failed. Please try again.' };
  }
});



const DEMO_PROCUREMENT = Object.freeze({
  mode: 'DEMO SAMPLE ONLY',
  project: 'SAMPLE',
  summary: {
    totalOrders: 2437,
    ordersWithIssues: 1013,
    totalIssues: 6,
    totalSpend: 14754723040,
    potentialExposure: 148489249,
    currency: 'NGN'
  },
  datasets: [
    { name: 'orders.csv', type: 'CSV', rows: 2437 },
    { name: 'approvals.csv', type: 'CSV', rows: 7836 },
    { name: 'invoices.csv', type: 'CSV', rows: 2486 },
    { name: 'payments.csv', type: 'CSV', rows: 2341 },
    { name: 'receipts.csv', type: 'CSV', rows: 2719 },
    { name: 'suppliers.csv', type: 'CSV', rows: 39 }
  ],
  findings: [
    { id: 'FND-108', title: 'Delivered quantity below purchase order', category: 'Delivery variance', severity: 'High', supplier: 'Northstar Supplies', affectedRecords: 4, status: 'Evidence review', reference: 'PO-SAMPLE-108', sourceFiles: ['orders.csv', 'receipts.csv'], evidence: { purchaseOrder: 'PO-SAMPLE-108', orderedQuantity: 100, receivedQuantity: 80, source: 'Illustrative linked order and receipt records', sourceRows: ['orders.csv:109', 'receipts.csv:84'], approvalTrail: 'Sample approval record present; verify authorised quantity against signed documents.' } },
    { id: 'FND-106', title: 'Unit price increased across repeat orders', category: 'Price movement', severity: 'Medium', supplier: 'Greenfield Trading', affectedRecords: 2, status: 'Needs validation', reference: 'PO-SAMPLE-106', sourceFiles: ['orders.csv', 'invoices.csv'], evidence: { purchaseOrder: 'PO-SAMPLE-106', orderUnitPrice: 1250, invoiceUnitPrice: 1400, currency: 'NGN', sourceRows: ['orders.csv:107', 'invoices.csv:93'], approvalTrail: 'Price amendment and approval must be verified before concluding a variance is unauthorised.' } },
    { id: 'FND-102', title: 'Approval took longer than target', category: 'Process delay', severity: 'Medium', supplier: 'Westline Partners', affectedRecords: 3, status: 'Open', reference: 'REQ-SAMPLE-102', sourceFiles: ['requisitions.csv', 'approvals.csv'], evidence: { requisition: 'REQ-SAMPLE-102', sourceRows: ['requisitions.csv:103', 'approvals.csv:221'], approvalTrail: 'Illustrative approval timestamps indicate a review delay; confirm applicable service target and complete workflow history.' } },
    { id: 'FND-111', title: 'Invoice reference appears more than once', category: 'Duplicate invoice indicator', severity: 'High', supplier: 'Eastpoint Distribution', affectedRecords: 2, status: 'Needs validation', reference: 'INV-SAMPLE-111', sourceFiles: ['invoices.csv', 'payments.csv'], evidence: { invoice: 'INV-SAMPLE-111', invoiceAmount: 485000, currency: 'NGN', sourceRows: ['invoices.csv:112', 'invoices.csv:198', 'payments.csv:144'], approvalTrail: 'The same illustrative invoice reference appears in two invoice rows and a payment extract. Check invoice identity, credit notes and payment status before concluding that a duplicate payment occurred.' } },
    { id: 'FND-114', title: 'Multiple purchase orders linked to one requisition', category: 'Purchase-order fragmentation', severity: 'Medium', supplier: 'Meridian Industrial', affectedRecords: 2, status: 'Evidence review', reference: 'REQ-SAMPLE-114', sourceFiles: ['requisitions.csv', 'orders.csv', 'approvals.csv'], evidence: { requisition: 'REQ-SAMPLE-114', purchaseOrders: ['PO-SAMPLE-114A', 'PO-SAMPLE-114B'], orderValues: [2450000, 2350000], currency: 'NGN', sourceRows: ['requisitions.csv:115', 'orders.csv:115', 'orders.csv:116', 'approvals.csv:309'], approvalTrail: 'Two illustrative purchase orders reference one requisition. Verify whether separate orders were permitted and whether approvals covered the combined value; this is not proof of intentional order splitting.' } },
    { id: 'FND-117', title: 'No matching approval row in the supplied extract', category: 'Approval evidence gap', severity: 'High', supplier: 'Crestline Office Solutions', affectedRecords: 1, status: 'Evidence review', reference: 'PO-SAMPLE-117', sourceFiles: ['orders.csv', 'approvals.csv'], evidence: { purchaseOrder: 'PO-SAMPLE-117', orderValue: 1320000, currency: 'NGN', sourceRows: ['orders.csv:118'], missingEvidence: ['No matching approval row was located in this illustrative approvals extract.'], approvalTrail: 'This identifies a gap in the supplied sample extract only. Check the complete approval workflow and delegated-authority records before concluding that approval was absent.' } }
  ],
  disclaimer: 'This is synthetic demonstration data only. It is not a live company analysis, confirmed loss, or proof of misconduct. Verify every illustrative record against source documents.'
});

async function getRovoProjectContext(payload, context) {
  // Only Forge-supplied context is trusted. A project key supplied by the UI/Rovo
  // request is accepted only after getAnalysisKeyForRequest verifies user access.
  const appContext = context || {};
  const projectKey = appContext?.extension?.project?.key
    ?? payload?.projectKey
    ?? appContext?.jira?.projectKey
    ?? appContext?.projectKey
    ?? null;
  const key = await getAnalysisKeyForRequest(appContext, { ...payload, projectKey });
  return {
    key,
    cloudId: appContext?.cloudId ?? null,
    projectKey: key ? projectKey : null
  };
}

export async function getProcurementSummary(payload, context) {
  if (payload?.workspaceMode === 'demo') return { ...DEMO_PROCUREMENT, priorityFindings: DEMO_PROCUREMENT.findings, totalFindings: 6, datasetCount: DEMO_PROCUREMENT.datasets.length, warnings: ['Synthetic fixture only; do not use as evidence about a real supplier or company.'] };
  const project = await getRovoProjectContext(payload, context);
  if (!project.key) return { error: 'Open the Seepsight Rovo agent from a Jira project with an uploaded procurement analysis.' };
  try {
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { message: 'No procurement analysis has been uploaded to this Jira project yet.' };
    const findings = await readFindingPage(project.key, saved, 0, 100);
    const priorityRank = { High: 3, Medium: 2, Low: 1 };
    findings.sort((a, b) => (priorityRank[b.severity] || 0) - (priorityRank[a.severity] || 0));
    return {
      project: project.projectKey,
      summary: saved.analysis.summary,
      datasetCount: saved.analysis.datasetCount ?? saved.analysis.datasets?.length ?? 0,
      datasets: (saved.analysis.datasets || []).map((item) => ({ name: item.name, type: item.type, rows: item.rows })),
      totalFindings: saved.findingCount ?? saved.analysis.findings?.length ?? 0,
      priorityFindings: findings.slice(0, 10),
      warnings: (saved.analysis.warnings || []).slice(0, 20),
      disclaimer: saved.analysis.disclaimer || 'Indicators require human verification; they are not confirmed losses or proof of misconduct.'
    };
  } catch {
    return { error: 'The saved procurement analysis could not be read from Jira storage.' };
  }
}

export async function searchProcurementFindings(payload, context) {
  if (payload?.workspaceMode === 'demo') {
    const offset = Math.max(0, Math.floor(Number(payload?.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(payload?.limit) || 25)));
    const query = String(payload?.query || '').trim().toLowerCase();
    const severity = String(payload?.severity || '').trim().toLowerCase();
    const filtered = DEMO_PROCUREMENT.findings.filter((finding) => (!severity || finding.severity.toLowerCase() === severity) && (!query || [finding.id, finding.title, finding.category, finding.supplier, finding.reference, JSON.stringify(finding.evidence)].join(' ').toLowerCase().includes(query)));
    const findings = filtered.slice(offset, offset + limit);
    const nextOffset = offset + findings.length;
    return { mode: DEMO_PROCUREMENT.mode, findings, offset, nextOffset, total: filtered.length, hasMore: nextOffset < filtered.length, disclaimer: DEMO_PROCUREMENT.disclaimer };
  }
  const project = await getRovoProjectContext(payload, context);
  if (!project.key) return { error: 'Open the Seepsight Rovo agent from a Jira project.' };
  try {
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { findings: [], total: 0, message: 'No procurement analysis is saved in this Jira project.' };
    const totalStored = saved.findingCount ?? saved.analysis.findings?.length ?? 0;
    const allMatches = [];
    // Search every persisted finding page before applying result pagination. Filtering
    // only the requested storage page silently hid matches in later pages.
    for (let offset = 0; offset < totalStored; offset += FINDING_PAGE_SIZE) {
      const page = await readFindingPage(project.key, saved, offset, FINDING_PAGE_SIZE);
      allMatches.push(...filterProcurementFindings(page, {
        query: payload?.query,
        severity: payload?.severity,
        limit: FINDING_PAGE_SIZE
      }).findings);
    }
    return filterProcurementFindings(allMatches, payload);
  } catch {
    return { findings: [], error: 'Procurement findings could not be retrieved.' };
  }
}


async function loadJiraInvestigation(project, saved) {
  const analysisId = String(saved?.evidenceUploadId || saved?.updatedAt || saved?.analysis?.createdAt || 'current-analysis');
  const storageKey = project.cloudId ? 'procurement-investigation:' + project.cloudId + ':' + project.projectKey + ':' + analysisId : null;
  const existing = storageKey ? await kvs.get(storageKey) : null;
  if (!existing?.issueKey || !isValidJiraIssueKey(existing.issueKey)) return null;
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${existing.issueKey}?fields=summary,status,assignee,updated,duedate`);
  if (!response.ok) return { issueKey: existing.issueKey, analysisId: existing.analysisId, summary: 'Existing Jira investigation', status: 'Jira status temporarily unavailable', assignee: 'Open the Jira issue to check the assignee', unavailable: true };
  const issue = await response.json();
  return { issueKey: existing.issueKey, analysisId: existing.analysisId, summary: issue.fields?.summary || 'Seepsight procurement investigation', status: issue.fields?.status?.name || 'Unknown', assignee: issue.fields?.assignee?.displayName || 'Unassigned', assigneeAccountId: issue.fields?.assignee?.accountId || null, updated: issue.fields?.updated || null, dueDate: issue.fields?.duedate || null };
}

async function getDemoInvestigationStorageKey(project) {
  if (!project?.cloudId || !project?.projectKey) return null;
  return 'procurement-investigation:demo:' + project.cloudId + ':' + project.projectKey;
}

async function loadDemoJiraInvestigation(project) {
  const storageKey = await getDemoInvestigationStorageKey(project);
  if (!storageKey) return null;
  const existing = await kvs.get(storageKey);
  if (!existing?.issueKey || !isValidJiraIssueKey(existing.issueKey)) return null;
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${existing.issueKey}?fields=summary,status,assignee,updated,duedate`);
  if (!response.ok) return { issueKey: existing.issueKey, analysisId: 'synthetic-demo', findingCount: existing.findingCount || DEMO_PROCUREMENT.findings.length, summary: 'Seepsight synthetic demo investigation', status: 'Jira status temporarily unavailable', assignee: 'Open the Jira issue to check the assignee', unavailable: true, demo: true };
  const issue = await response.json();
  return {
    issueKey: existing.issueKey,
    analysisId: 'synthetic-demo',
    findingCount: existing.findingCount || DEMO_PROCUREMENT.findings.length,
    summary: issue.fields?.summary || 'Seepsight synthetic demo investigation',
    status: issue.fields?.status?.name || 'Unknown',
    assignee: issue.fields?.assignee?.displayName || 'Unassigned',
    assigneeAccountId: issue.fields?.assignee?.accountId || null,
    updated: issue.fields?.updated || null,
    dueDate: issue.fields?.duedate || null,
    demo: true
  };
}

async function createDemoProcurementInvestigation(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  if (!project.key || !/^[A-Z][A-Z0-9_]{0,9}$/.test(project.projectKey || '')) return { success: false, error: 'Open the demo workspace from a Jira project where you have access.' };
  try {
    const storageKey = await getDemoInvestigationStorageKey(project);
    if (!storageKey) return { success: false, error: 'The Jira workspace identity is unavailable; the demo investigation cannot be safely tracked.' };
    const existing = await loadDemoJiraInvestigation(project);
    if (existing) return { success: true, ...existing, existing: true, message: 'Demo investigation ' + existing.issueKey + ' already exists in this Jira project.' };

    const findings = DEMO_PROCUREMENT.findings;
    if (!findings.length) return { success: false, error: 'The synthetic demo fixture contains no detailed findings to investigate.' };
    const projectResponse = await api.asUser().requestJira(route`/rest/api/3/project/${project.projectKey}`);
    if (!projectResponse.ok) return { success: false, error: 'Could not verify the Jira project or your permissions.' };
    const jiraProject = await projectResponse.json();
    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issuetype/project?projectId=${jiraProject.id}`);
    if (!typesResponse.ok) return { success: false, error: 'Could not load Jira issue types for this project.' };
    const types = await typesResponse.json();
    const taskType = Array.isArray(types) ? types.find((item) => item?.name?.toLowerCase() === 'task' && item?.id) : null;
    if (!taskType) return { success: false, error: 'The Jira project does not have the Task issue type.' };

    const lines = findings.map((finding, index) => [
      (index + 1) + '. ' + finding.id + ' — ' + finding.title,
      'Category: ' + finding.category,
      'Severity: ' + finding.severity,
      'Supplier: ' + finding.supplier,
      'Reference: ' + finding.reference,
      'Source files: ' + finding.sourceFiles.join(', '),
      'Evidence: ' + JSON.stringify(finding.evidence)
    ].join('\n'));
    const descriptionText = [
      'SEEPSIGHT SYNTHETIC DEMO — CONSOLIDATED PROCUREMENT INVESTIGATION',
      'This Jira issue demonstrates the same investigation workflow used by the company workspace. All records below are synthetic and are not evidence about a real company or supplier.',
      'One Jira investigation covers every detailed finding currently available in the synthetic fixture.',
      'Aggregate demo summary reports ' + DEMO_PROCUREMENT.summary.totalIssues + ' issue groups, but only ' + findings.length + ' individually documented findings are available in this fixture. No missing finding details have been invented.',
      'Purchase orders reviewed: ' + DEMO_PROCUREMENT.summary.totalOrders.toLocaleString(),
      'Orders with findings: ' + DEMO_PROCUREMENT.summary.ordersWithIssues.toLocaleString(),
      'Potential exposure: ' + DEMO_PROCUREMENT.summary.currency + ' ' + DEMO_PROCUREMENT.summary.potentialExposure.toLocaleString(),
      'Potential exposure is not confirmed financial loss.',
      '',
      ...lines,
      '',
      'INVESTIGATION GUIDANCE',
      'Review the illustrative evidence, record investigation notes and follow-up actions, assign an accountable Jira user, and track this issue through the Jira project workflow. Clearly retain the synthetic-data disclaimer.'
    ].join('\n');
    if (descriptionText.length > 28000) return { success: false, error: 'The synthetic demo investigation exceeds Jira description limits. No issue was created.' };
    const description = { type: 'doc', version: 1, content: descriptionText.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line.slice(0, 3000) }] : [] })) };
    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        project: { id: String(jiraProject.id) },
        issuetype: { id: String(taskType.id) },
        summary: 'Seepsight DEMO procurement investigation — ' + findings.length + ' findings',
        description,
        labels: ['seepsight-demo', 'synthetic-data']
      } })
    });
    if (!createdResponse.ok) return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira tasks in this project.' : 'Jira could not create the synthetic demo investigation. Check the project issue type and required fields.' };
    const created = await createdResponse.json();
    if (!isValidJiraIssueKey(created?.key)) return { success: false, error: 'Jira did not return a valid demo investigation reference.' };
    let trackingSaved = true;
    try {
      await kvs.set(storageKey, { issueKey: created.key, analysisId: 'synthetic-demo', findingCount: findings.length, createdAt: new Date().toISOString() });
    } catch { trackingSaved = false; }
    return {
      success: true,
      issueKey: created.key,
      findingCount: findings.length,
      analysisId: 'synthetic-demo',
      demo: true,
      trackingSaved,
      message: trackingSaved
        ? 'One synthetic demo Jira investigation ' + created.key + ' was created with all ' + findings.length + ' detailed demo findings.'
        : 'Jira created synthetic demo investigation ' + created.key + ', but Seepsight could not save its tracking reference. Open the Jira issue directly and avoid retrying creation.'
    };
  } catch {
    return { success: false, error: 'The synthetic demo Jira investigation could not be created. Please retry.' };
  }
}

export async function getProcurementInvestigation(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  if (payload?.workspaceMode === 'demo') {
    if (!project.key) return { investigation: null, error: 'Open the Seepsight demo from a Jira project.' };
    try { return { investigation: await loadDemoJiraInvestigation(project), demo: true, disclaimer: DEMO_PROCUREMENT.disclaimer }; }
    catch { return { investigation: null, error: 'The synthetic demo investigation could not be loaded.' }; }
  }
  if (!project.key) return { investigation: null, error: 'Open this action from the Seepsight Jira project.' };
  try {
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { investigation: null, message: 'Upload a company analysis first.' };
    return { investigation: await loadJiraInvestigation(project, saved) };
  } catch {
    return { investigation: null, error: 'The Jira investigation could not be loaded.' };
  }
}

export async function createProcurementInvestigation(payload, context) {
  if (payload?.workspaceMode === 'demo') return createDemoProcurementInvestigation(payload, context);
  const project = await getRovoProjectContext(payload, context);
  if (!project.key || !/^[A-Z][A-Z0-9_]{0,9}$/.test(project.projectKey || '')) return { success: false, error: 'A valid Jira project is required.' };
  try {
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { success: false, error: 'No procurement analysis is saved in this Jira project.' };
    const analysisId = String(saved.evidenceUploadId || saved.updatedAt || saved.analysis?.createdAt || 'current-analysis');
    const storageKey = project.cloudId ? 'procurement-investigation:' + project.cloudId + ':' + project.projectKey + ':' + analysisId : null;
    const existing = await loadJiraInvestigation(project, saved);
    if (existing) return { success: true, ...existing, existing: true, message: 'Investigation ' + existing.issueKey + ' already exists for this project analysis.' };
    const total = saved.findingCount ?? saved.analysis.findings?.length ?? 0;
    if (!total) return { success: false, error: 'There are no detected findings to investigate.' };
    const findings = [];
    for (let offset = 0; offset < total; offset += FINDING_PAGE_SIZE) findings.push(...await readFindingPage(project.key, saved, offset, FINDING_PAGE_SIZE));
    if (findings.length !== total) return { success: false, error: 'Not all findings could be loaded. No Jira issue was created; please retry.' };
    const projectResponse = await api.asUser().requestJira(route`/rest/api/3/project/${project.projectKey}`);
    if (!projectResponse.ok) return { success: false, error: 'Could not verify the Jira project or your permissions.' };
    const jiraProject = await projectResponse.json();
    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issuetype/project?projectId=${jiraProject.id}`);
    if (!typesResponse.ok) return { success: false, error: 'Could not load Jira issue types for this project.' };
    const types = await typesResponse.json();
    const taskType = Array.isArray(types) ? types.find((item) => item?.name?.toLowerCase() === 'task' && item?.id) : null;
    if (!taskType) return { success: false, error: 'The Jira project does not have the Task issue type.' };
    const lines = findings.map((f, i) => (i + 1) + '. ' + f.id + ' — ' + (f.title || f.category) + ' | Severity: ' + f.severity + ' | Suppliers: ' + ((f.supplierNames || [f.supplier]).filter(Boolean).join(', ') || 'Not specified') + ' | Affected records: ' + (f.affectedRecords || f.evidenceRecordCount || 0) + ' | Sources: ' + ((f.sourceFiles || []).join(', ') || 'Not specified') + ' | Reference: ' + (f.reference || 'Not specified'));
    const descriptionText = [
      'SEEPSIGHT CONSOLIDATED PROCUREMENT INVESTIGATION',
      'One Jira investigation covers every finding in this uploaded analysis. Findings remain separately identifiable below.',
      'Evidence-led review only; this is not a confirmed loss or proof of misconduct.',
      'Analysis reference: ' + analysisId,
      'Datasets: ' + ((saved.analysis.datasets || []).map((d) => d.name).join(', ') || 'Not specified'),
      'Source rows analysed: ' + Number(saved.analysis.rowCount || 0).toLocaleString(),
      'Total findings: ' + findings.length, '', ...lines, '',
      'INVESTIGATION GUIDANCE',
      'Verify each finding against supporting purchase orders, invoices, receipts, approvals, contracts and supplier records. Record missing evidence, conclusions and corrective actions. Distinguish potential exposure from confirmed loss.'
    ].join('\n');
    if (descriptionText.length > 28000) return { success: false, error: 'This analysis contains too much finding detail for one Jira issue description. No issue was created; reduce the analysis size or split the source data before retrying.' };
    const description = { type: 'doc', version: 1, content: descriptionText.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line.slice(0, 3000) }] : [] })) };
    const fields = { project: { id: String(jiraProject.id) }, issuetype: { id: String(taskType.id) }, summary: ('Seepsight procurement investigation — ' + findings.length + ' finding(s)').slice(0, 250), description };
    const assigneeAccountId = String(payload?.assigneeAccountId || '').trim();
    if (assigneeAccountId && assigneeAccountId.length <= 128) fields.assignee = { accountId: assigneeAccountId };
    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields })
    });
    if (!createdResponse.ok) return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira tasks in this project.' : createdResponse.status === 400 ? 'Jira rejected the investigation fields. Check the assignee and project configuration.' : 'Jira could not create the consolidated investigation.' };
    const created = await createdResponse.json();
    if (!isValidJiraIssueKey(created?.key)) return { success: false, error: 'Jira did not return a valid investigation reference.' };
    if (storageKey) {
      try { await kvs.set(storageKey, { issueKey: created.key, analysisId, findingCount: findings.length, createdAt: new Date().toISOString() }); } catch { /* Jira is the source of truth. */ }
    }
    return { success: true, issueKey: created.key, findingCount: findings.length, analysisId, message: 'One Jira investigation ' + created.key + ' was created with all ' + findings.length + ' findings.' };
  } catch {
    return { success: false, error: 'The consolidated Jira investigation could not be created. Please retry.' };
  }
}



export async function searchInvestigationAssignees(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  const query = String(payload?.query || '').trim().slice(0, 100);
  if (!project.projectKey || query.length < 2) return { users: [] };
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/user/assignable/search?project=${project.projectKey}&query=${query}&maxResults=20`);
    if (!response.ok) return { users: [], error: 'Could not search assignable Jira users. Check project permissions.' };
    const users = await response.json();
    return { users: (Array.isArray(users) ? users : []).filter((u) => u?.accountId && u?.displayName).map((u) => ({ accountId: u.accountId, displayName: u.displayName, emailAddress: u.emailAddress || '' })) };
  } catch { return { users: [], error: 'Jira users could not be loaded.' }; }
}

export async function assignProcurementInvestigation(payload, context) {
  const project = await getRovoProjectContext(payload, context);
  const accountId = String(payload?.assigneeAccountId || '').trim();
  if (payload?.workspaceMode === 'demo') {
    if (!project.projectKey || !accountId || accountId.length > 128) return { success: false, error: 'Choose a valid Jira assignee for the demo investigation.' };
    try {
      const investigation = await loadDemoJiraInvestigation(project);
      if (!investigation?.issueKey) return { success: false, error: 'Create the consolidated demo investigation before assigning it.' };
      const response = await api.asUser().requestJira(route`/rest/api/3/issue/${investigation.issueKey}/assignee`, {
        method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId })
      });
      if (!response.ok) return { success: false, error: response.status === 403 ? 'You do not have permission to assign this Jira issue.' : 'Jira could not assign the demo investigation. Confirm that the selected user is assignable.' };
      return { success: true, issueKey: investigation.issueKey, assigneeAccountId: accountId, demo: true, message: 'Synthetic demo investigation ' + investigation.issueKey + ' assigned successfully.' };
    } catch { return { success: false, error: 'The synthetic demo investigation could not be assigned.' }; }
  }
  if (!project.projectKey || !accountId || accountId.length > 128) return { success: false, error: 'Choose a valid Jira assignee.' };
  try {
    const saved = await kvs.get(project.key);
    if (!saved?.analysis) return { success: false, error: 'No saved company analysis exists in this project.' };
    const investigation = await loadJiraInvestigation(project, saved);
    if (!investigation?.issueKey) return { success: false, error: 'Create the consolidated investigation before assigning it.' };
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${investigation.issueKey}/assignee`, {
      method: 'PUT', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId })
    });
    if (!response.ok) return { success: false, error: response.status === 403 ? 'You do not have permission to assign this Jira issue.' : 'Jira could not assign the investigation. Confirm that the selected user is assignable.' };
    return { success: true, issueKey: investigation.issueKey, assigneeAccountId: accountId, message: 'Investigation ' + investigation.issueKey + ' assigned successfully.' };
  } catch { return { success: false, error: 'The Jira investigation could not be assigned.' }; }
}

resolver.define('searchInvestigationAssignees', async ({ payload, context }) => searchInvestigationAssignees(payload, context));
resolver.define('assignProcurementInvestigation', async ({ payload, context }) => assignProcurementInvestigation(payload, context));

resolver.define('createProcurementInvestigation', async ({ payload, context }) => createProcurementInvestigation(payload, context));
resolver.define('getProcurementInvestigation', async ({ payload, context }) => getProcurementInvestigation(payload, context));

export const handler = resolver.getDefinitions();
