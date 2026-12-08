import Resolver from '@forge/resolver';
import { api, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createHealthPayload } from './health-status.mjs';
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

resolver.define('getProjectContext', async ({ context }) => ({
  cloudId: context?.cloudId ?? null,
  projectKey: context?.extension?.project?.key ?? null,
  projectId: context?.extension?.project?.id ?? null
}));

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
  const projectKey = context?.extension?.project?.key;
  if (!cloudId || !/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '')) return null;
  return `procurement-analysis:${cloudId}:${projectKey}`;
}

resolver.define('getProcurementAnalysis', async ({ context }) => {
  const key = getAnalysisKey(context);
  if (!key) return { analysis: null, error: 'Open the app from a Jira project.' };
  try {
    const saved = await kvs.get(key);
    return { analysis: saved?.analysis || null };
  } catch {
    return { analysis: null, error: 'Saved procurement analysis is temporarily unavailable.' };
  }
});

resolver.define('saveProcurementAnalysis', async ({ payload, context }) => {
  const key = getAnalysisKey(context);
  const analysis = payload?.analysis;
  if (!key) return { success: false, error: 'Open the app from a valid Jira project.' };
  if (!analysis || !Array.isArray(analysis.findings) || !Array.isArray(analysis.suppliers) || !analysis.summary) {
    return { success: false, error: 'The submitted analysis is incomplete.' };
  }
  const compact = { ...analysis, findings: analysis.findings.slice(0, 120), suppliers: analysis.suppliers.slice(0, 100) };
  if (JSON.stringify(compact).length > 24000) return { success: false, error: 'This analysis is too large to save in the project workspace. Please upload a smaller dataset.' };
  try {
    await kvs.set(key, { analysis: compact, updatedAt: new Date().toISOString() });
    return { success: true, analysis: compact };
  } catch {
    return { success: false, error: 'Could not save this analysis to Jira storage. Try a smaller file.' };
  }
});

resolver.define('createFindingIssue', async ({ payload, context }) => {
  const projectKey = context?.extension?.project?.key;
  const finding = payload?.finding;
  if (!/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey || '') || !finding || typeof finding.title !== 'string' || typeof finding.category !== 'string') {
    return { success: false, error: 'A valid project and procurement finding are required.' };
  }
  try {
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
      { type: 'paragraph', content: [{ type: 'text', text: 'Seepsight procurement indicator generated from an uploaded project dataset. This is an indicator for human verification, not a confirmed loss or misconduct finding.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Category: ${finding.category} | Severity: ${finding.severity || 'Unrated'} | Supplier: ${finding.supplier || 'Unspecified'} | Source reference: ${finding.reference || 'Not supplied'} | Source row: ${finding.sourceRow || 'Not supplied'}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: `Evidence values: ${evidenceText}` }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Reviewer action: verify the signed purchase order, invoice, delivery confirmation, goods-received note and approved price schedule. Record missing evidence and distinguish potential exposure from confirmed loss.' }] }
    ] };
    const createdResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { id: String(project.id) }, issuetype: { id: String(taskType.id) }, summary: `Seepsight: ${finding.title}`.slice(0, 250), description } })
    });
    if (!createdResponse.ok) return { success: false, error: createdResponse.status === 403 ? 'You do not have permission to create Jira issues in this project.' : 'Jira could not create this investigation issue.' };
    const created = await createdResponse.json();
    return { success: true, issueKey: created.key, message: `Investigation ${created.key} created in ${projectKey}.` };
  } catch {
    return { success: false, error: 'Jira investigation creation failed. Please try again.' };
  }
});

export const handler = resolver.getDefinitions();
