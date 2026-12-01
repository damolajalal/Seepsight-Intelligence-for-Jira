import { asUser, route } from '@forge/api';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/;

export async function inspectProcurementIssue(payload, context) {
  const issueKey = typeof payload?.issueKey === 'string'
    ? payload.issueKey.trim().toUpperCase()
    : '';

  if (!context?.accountId) {
    return { success: false, error: 'User context is unavailable.' };
  }

  if (!ISSUE_KEY_PATTERN.test(issueKey)) {
    return { success: false, error: 'Provide a valid Jira issue key, such as PROC-123.' };
  }

  try {
    const response = await asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,status,issuetype,assignee,labels,created,updated`
    );

    if (!response?.ok) {
      return {
        success: false,
        error: response.status === 404
          ? 'The issue was not found or you do not have permission to view it.'
          : 'Jira could not retrieve this issue. Please try again.'
      };
    }

    const data = await response.json();
    const fields = data?.fields ?? {};

    return {
      success: true,
      issueKey,
      issue: {
        summary: String(fields.summary ?? '').slice(0, 500),
        status: fields.status?.name ?? 'Unknown',
        issueType: fields.issuetype?.name ?? 'Unknown',
        assignee: fields.assignee?.displayName ?? 'Unassigned',
        labels: Array.isArray(fields.labels) ? fields.labels.slice(0, 20) : [],
        created: fields.created ?? null,
        updated: fields.updated ?? null
      },
      limitation: 'This is Jira issue information only. It does not establish a procurement irregularity or verify source documents or live Seepsight findings.'
    };
  } catch {
    return {
      success: false,
      error: 'Unable to retrieve the Jira issue right now.'
    };
  }
}
