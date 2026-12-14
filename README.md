# Seepsight Intelligence for Jira

Evidence-first procurement risk and investigation management inside Jira.

## Current implementation

Seepsight is a Jira-native Atlassian Forge app with a global Jira entry, project workspace and issue panel. It is designed for procurement and finance teams that need to reconcile purchasing records, understand supplier risk, and turn evidence-backed indicators into accountable Jira investigations.

Implemented features:
- Jira global page and project page with project selection and project-scoped data.
- Procurement upload for multiple CSV, Excel (.xlsx) and JSON files.
- Dataset classification and multi-file correlation across purchase orders, receipts, invoices, approvals, supplier master data, payments, requisitions, contracts, quotations, inventory and related procurement records.
- Evidence-linked findings, supplier risk summaries, potential exposure calculations and missing-data warnings.
- Project-scoped persistence of analysis, findings and supporting evidence in Forge KVS.
- One consolidated Jira investigation per selected analysis, with status retrieval, assignable-user search and assignment.
- A separate synthetic demo workspace that does not read company uploads.
- Native Forge Rovo agent, **Seepsight Procurement**, with actions for analysis summary, finding search, investigation creation, investigation status and assignment.
- Jira issue panel with a saved evidence-review checklist and explicit user-triggered follow-up task creation.
- Automated unit, manifest, security-contract and UI tests.

## Data integrity and limitations

The built-in demo contains synthetic records only. It must not be presented as live company data or as proof of supplier misconduct. The six documented demo findings are illustrative examples that require human verification.

Company mode analyses procurement files uploaded by an authorised user into the selected Jira project. This Forge app is not currently connected to the separate Seepsight Streamlit production workspace or a public external procurement API. Potential exposure is an estimate, not a confirmed loss, saving or recovery. Findings must be checked against original source documents and relevant approvals.

## Atlassian technology

- **Forge:** app hosting, Jira modules, server-side resolver functions and app storage.
- **Jira:** project context, authenticated issue creation, investigation status and assignment.
- **Rovo:** native `rovo:agent` module and reusable procurement actions.
- **Custom UI:** responsive dashboard and issue panel, bundled with esbuild.

See [the Codegeist 2026 submission pack](docs/CODEGEIST_2026_SUBMISSION_PACK.md) for the project description, judging category, Rovo bonus-prize positioning, judge test prompts, installation steps and video plan.

## Local development

Requirements: Node.js 24, npm, Forge CLI and an Atlassian developer account with access to the app.

1. Open the repository root.
2. Install dependencies: `npm install`.
3. Build the Custom UI: `npm run build:ui`.
4. Run tests: `npm test`.
5. Run authenticated manifest validation: `npx forge lint`.
6. Deploy to the development environment: `npx forge deploy --environment development`.
7. Upgrade the existing app on the Codegeist Rovo-enabled site: `npx forge install --upgrade --site one-atlas-ndvw.atlassian.net --product jira --environment development`.

Do not run `forge register` again: this repository already uses the existing Seepsight Forge app ID. Do not deploy production or enable public sharing until the final acceptance checks pass.

## Security principles

- Jira API operations use the signed-in user's permissions.
- Keep Forge scopes limited to the implemented Jira, storage and Rovo features.
- Never place API tokens, service credentials or private keys in browser assets or Git.
- Keep company and demo workspace data isolated.
- Clearly label synthetic data and potential exposure estimates.
- Require explicit user action before creating Jira investigations or follow-up tasks.

## Codegeist 2026 release gates

Before submission:
- Run unit tests, UI build and authenticated Forge lint.
- Verify CSV, XLSX and JSON uploads in Jira.
- Verify evidence review and the complete consolidated investigation workflow.
- Verify Rovo summary, finding search, issue creation, status and assignment in the Codegeist Rovo-enabled site.
- Test judge access and permissions.
- Deploy the final validated build to Forge production, enable app sharing and generate the judge installation link.
- Publish a YouTube demo under five minutes and complete all required Devpost fields.

See the [Codegeist demo runbook](docs/CODEGEIST_DEMO_RUNBOOK.md) and [submission pack](docs/CODEGEIST_2026_SUBMISSION_PACK.md).
