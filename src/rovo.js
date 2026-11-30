import { asUser, route } from '@forge/api';

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,29}-[1-9][0-9]{0,9}$/;

function cleanText(value, maxLength = 300) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

/**
 * Read-only Rovo action. It retrieves Jira issue metadata only.
 * It does not query the Seepsight procurement engine or verify source documents.
 */
export async function inspectProcurementIssue(payload) {
  const issueKey = cleanText(payload?.issueKey, 40)?.toUpperCase();
  if (!issueKey || !ISSUE_KEY_PATTERN.test(issueKey)) {
    return {
      success: false,
      error: 'Provide a valid Jira issue key, for example PROC-123.'
    };
  }

  try {
    const response = await asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,status,issuetype,assignee,labels,project`
    );

    if (!response?.ok) {
      if (response?.status === 404) {
        return { success: false, issueKey, error: 'The issue was not found or you do not have permission to view it.' };
      }
      if (response?.status === 403) {
        return { success: false, issueKey, error: 'You do not have permission to view this Jira issue.' };
      }
      return { success: false, issueKey, error: 'Jira could not provide this issue right now.' };
    }

    const data = await response.json();
    const fields = data?.fields ?? {};
    return {
      success: true,
      source: 'Jira issue record',
      issue: {
        key: issueKey,
        summary: cleanText(fields.summary),
        status: cleanText(fields.status?.name, 100),
        issueType: cleanText(fields.issuetype?.name, 100),
        projectKey: cleanText(fields.project?.key, 40),
        assignee: cleanText(fields.assignee?.displayName, 120),
        labels: Array.isArray(fields.labels)
          ? fields.labels.filter((label) => typeof label === 'string').slice(0, 30)
          : []
      },
      evidenceBoundary: 'This action reads Jira issue metadata only. It does not retrieve purchase orders, invoices, delivery notes, goods-received notes, supplier master data, or live Seepsight detector results. Do not infer or calculate procurement loss from missing data.'
    };
  } catch {
    return { success: false, issueKey, error: 'Unable to contact Jira. Please try again.' };
  }
}
