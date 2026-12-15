const params = new URLSearchParams(globalThis.location?.search || '');
const issueState = params.get('issueState');
const dashboardState = params.get('dashboardState');
const savedReviews = new Map();
let jiraLinked = false;
let savedProcurementAnalysis = null;
const savedSourceChunks = new Map();

export const view = {
  async getContext() {
    if (dashboardState === 'context-failure') throw new Error('SIMULATED_CONTEXT_FAILURE_SECRET');
    if (dashboardState === 'global-context') return { extension: {} };
    return { extension: { project: { key: 'DEMO' } } };
  }
};

export async function invoke(resolverName, payload = {}) {
  if (resolverName === 'listAccessibleProjects') return { projects: [{ key: 'DEMO', name: 'Demo Project' }, { key: 'PROC', name: 'Procurement' }] };
  if (resolverName === 'getHealth') {
    if (dashboardState === 'health-failure') throw new Error('SIMULATED_HEALTH_FAILURE_SECRET');
    if (dashboardState === 'health-warning') return { status: 'unavailable' };
    return { status: 'scaffold' };
  }
  if (resolverName === 'getProcurementAnalysis') {
    if (dashboardState === 'project-failure') throw new Error('SIMULATED_PROJECT_FAILURE_SECRET');
    return { analysis: savedProcurementAnalysis };
  }
  if (resolverName === 'getProcurementDatasetPage') {
    const descriptors = savedProcurementAnalysis?.sourceTables?.[payload.dataset] || [];
    const total = descriptors.reduce((sum, item) => sum + item.count, 0);
    const rows = descriptors.flatMap((item) => savedSourceChunks.get(`${savedProcurementAnalysis.sourceUploadId}:${payload.dataset}:${item.index}`) || []);
    const offset = Number(payload.offset || 0);
    return { rows: rows.slice(offset, offset + Number(payload.limit || 100)), total, offset, dataset: payload.dataset };
  }
  if (resolverName === 'saveProcurementSourceChunk') {
    const key = `${payload.uploadId}:${payload.dataset}:${payload.chunkIndex}`;
    savedSourceChunks.set(key, payload.rows || []);
    return { success: true, dataset: payload.dataset, chunkIndex: payload.chunkIndex, rowCount: payload.rows?.length || 0 };
  }
  if (resolverName === 'saveProcurementAnalysis') {
    savedProcurementAnalysis = { ...payload.analysis, sourceTables: payload.sourceTableDescriptors || {}, sourceUploadId: payload.sourceUploadId };
    return { success: true, analysis: { ...savedProcurementAnalysis, findings: payload.analysis.findings.slice(0, 100), findingCount: payload.analysis.findings.length } };
  }
  if (resolverName === 'getProcurementAnalysisPage') {
    const offset = Number(payload.offset || 0);
    return { findings: (savedProcurementAnalysis?.findings || []).slice(offset, offset + 100), offset, total: savedProcurementAnalysis?.findings?.length || 0 };
  }
  if (resolverName === 'getProjectContext') {
    if (dashboardState === 'project-failure') throw new Error('SIMULATED_PROJECT_FAILURE_SECRET');
    return { projectKey: 'DEMO' };
  }
  if (resolverName === 'createFollowUpTask') return { success: true, taskKey: 'DEMO-202', linked: true, message: 'Jira task DEMO-202 was created and linked to DEMO-101.' };
  if (resolverName === 'getEvidenceReview') return savedReviews.get('DEMO-101') || { reviewedEvidence: [], reviewCompleted: false };
  if (resolverName === 'saveEvidenceReview') {
    const value = { reviewedEvidence: payload.reviewedEvidence || [], reviewCompleted: payload.reviewCompleted === true };
    savedReviews.set('DEMO-101', value);
    return { success: true, ...value };
  }
  if (resolverName === 'getCurrentIssue') {
    if (issueState === 'missing') {
      return { issueKey: 'DEMO-101', issue: null, error: 'This Jira issue could not be found. It may have been moved or deleted.' };
    }
    if (issueState === 'forbidden') {
      return { issueKey: 'DEMO-101', issue: null, error: 'You do not have permission to view this Jira issue.' };
    }
    if (issueState === 'unavailable') throw new Error('SIMULATED_INTERNAL_FAILURE_SECRET');
    return {
      issue: {
        key: 'DEMO-101',
        summary: 'Review sample procurement evidence',
        status: 'In Progress',
        issueType: 'Task',
        assignee: 'Demo Reviewer'
      }
    };
  }
  return null;
}

export const permissions = {
  remote: {
    async set() { return { success: true }; },
    async get() { return { remotes: [] }; }
  }
};

export async function invokeRemote(options = {}) {
  if (options.path === '/api/v1/jira/context') {
    return { status: 200, body: jiraLinked ? { linked: true, company_name: 'Demo Company' } : { linked: false } };
  }
  if (options.path === '/api/v1/jira/pair') {
    jiraLinked = true;
    return { status: 200, body: { linked: true, company_name: 'Demo Company' } };
  }
  if (options.path === '/api/v1/jira/unlink') {
    const revoked = jiraLinked;
    jiraLinked = false;
    return { status: 200, body: { linked: false, revoked } };
  }
  return { status: 404, body: { error: 'Unknown fixture route' } };
}


export async function requestRemote(remoteKey, options = {}) {
  if (remoteKey !== 'seepsight-cloudflare' || options.path !== '/api/v1/jira/workspace') {
    return { ok: false, status: 404, async json() { return { linked: false }; } };
  }
  return {
    ok: true,
    status: 200,
    async json() {
      return { linked: false, mode: 'preview', has_snapshot: false, findings: [], analysis_tables: {}, analysis_context: {} };
    }
  };
}

export const rovo = {
  async isEnabled() { return true; },
  async open(payload) { globalThis.__lastRovoPayload = payload; }
};

export async function requestTeamworkGraph(query, variables = {}) {
  globalThis.__lastTeamworkGraphRequest = { query, variables };
  if (dashboardState === 'teamgraph-failure') return { errors: [{ message: 'Simulated Teamwork Graph failure' }] };
  return {
    data: {
      customQuery: {
        edges: [{
          node: {
            columns: [{
              key: 'teams',
              value: {
                __typename: 'CypherQueryResultListNode',
                nodes: [{
                  id: 'ari:cloud:identity::team/demo-team',
                  data: {
                    __typename: 'AtlassianTeam',
                    id: 'ari:cloud:identity::team/demo-team',
                    displayName: 'Procurement Operations'
                  }
                }]
              }
            }]
          }
        }]
      }
    }
  };
}
