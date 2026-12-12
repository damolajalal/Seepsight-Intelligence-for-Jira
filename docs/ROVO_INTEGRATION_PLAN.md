> **Current delivery status (12 December 2026):** Phase 1 Jira-native procurement ingestion and analysis is the active priority. Keep the existing `rovo:agent` (Seepsight Procurement) intact while Phase 1 is validated. The Assignable Rovo Agent (`rovo:agentConnector`) and A2A endpoint are a later phase; they are not considered deployed or available until the manifest, secure endpoint, FIT authentication, user permissions, assignment, @mention, Rovo Chat, polling and tenant-isolation tests all pass. The external Hub/Cloudflare sync is paused and must not block Phase 1. Live uploaded company analysis and the synthetic demo remain separate. Do not deploy, pair, or claim the connector is live based only on this design document.

# Rovo integration plan

Status: Assignable Agent architecture selected for implementation. No Rovo connector is enabled or deployed yet.

## Product decision

The primary Rovo deliverable is **Seepsight Procurement Intelligence**, an external Jira Assignable Agent registered through Forge `rovo:agentConnector`.

This is distinct from a native Forge `rovo:agent`:
- `rovo:agent` runs as an Atlassian-hosted app agent with a custom prompt and Forge actions.
- `rovo:agentConnector` registers a remote agent that can be assigned Jira work items, @mentioned in comments, and used in Rovo Chat.

The Assignable Agent route is selected because the product goal includes assigning procurement investigation work to Seepsight inside Jira.

## Target architecture

- **Jira / Forge:** registers the agent and supplies trusted invocation context.
- **Seepsight remote agent:** a separate service implementing Atlassian's Jira-compatible A2A 1.0 JSON-RPC subset.
- **Seepsight intelligence:** eventually reads authorised, normalised findings and evidence from the Seepsight API / Firestore.
- **Current development mode:** the backend has a read-only path to retrieve the linked company's latest completed Firestore analysis after verifying the Jira user's active membership. This path is not production-verified because the API is not deployed.

The remote agent may share the existing FastAPI service deployment, but its A2A routes, request authentication, tenant mapping, task state and data access must remain clearly separated from the existing Forge Remote FIT API routes.

## Agent identity and purpose

Name: **Seepsight Procurement Intelligence** (current preferred wording; 34 characters)

Atlassian's `rovo:agentConnector.name` limit is 30 characters. Before registering the connector, confirm a shorter display name; **Seepsight Procurement** (21 characters) is a safe proposed alternative. Do not deploy the over-limit name.

Purpose:
- Review procurement-related Jira work items assigned to it.
- Explain the procurement concern using only information actually present in the authorised Jira issue and verified Seepsight evidence.
- Identify missing documents, quantities, approvals, supplier responses and reconciliation steps.
- Ask the assigning user for missing context rather than guessing.
- Return a concise investigation summary and recommended next steps.

## Mandatory behaviour and safety rules

- Never invent a procurement finding, supplier, amount, currency, document, confidence score, or completed action.
- Clearly distinguish illustrative sample content from verified production evidence.
- Distinguish potential exposure from confirmed loss, recovered savings, and approved financial amounts.
- Preserve numeric values, currency and units exactly as provided by authorised sources.
- Cite Jira issue keys and any finding/evidence/source-record IDs actually returned by an authorised source.
- If evidence is incomplete, conflicting, stale or unavailable, state that explicitly.
- Do not use a Jira issue key, tenant ID, account ID, company ID or supplier ID extracted from model text as proof of authorisation.
- Do not retain or share task memory across users or task contexts.
- Fetch additional Jira content only using the invoking user's `x-forge-oauth-user` token so Jira permissions are respected.
- Do not create, update, assign, transition, comment on, or resolve Jira work items without a separately designed explicit user-confirmation flow and permission checks.

## A2A service requirements

The remote service must implement the Jira-compatible A2A 1.0 JSON-RPC methods and task lifecycle required by Atlassian, including:
- `SendMessage` for assignment, @mention, manual invocation and Rovo Chat messages.
- `GetTask` for task polling and progress.
- `CancelTask` for cancellation.
- Context and task identifiers with only one active task per context.
- Correct terminal and interrupted states, including completed, failed, canceled, rejected, input-required and auth-required.
- Streaming may be added after the synchronous request/response flow passes tests.

Every inbound Jira request must validate the Forge Invocation Token (FIT) using Atlassian JWKS before processing. Installation and upgrade webhooks must also be verified. The service must maintain a tenant installation record and support an explicit administrator mapping from a Jira site to a Seepsight company before any production data is accessible.

When fetching Jira data, use the end-user token (`x-forge-oauth-user`) rather than the app system token, unless a narrowly scoped system operation is specifically justified. Never bypass the assigning user's Jira permissions.

## Implementation phases

1. **Protocol foundation:** add a separately tested A2A JSON-RPC service with synthetic fixtures only; validate FIT and task lifecycle; do not enable a public manifest connector yet.
2. **Jira registration:** once a verified HTTPS host exists, add the `rovo:agentConnector`, endpoint, remote, installation lifecycle and required least-privilege scopes to the Forge manifest.
3. **Assignable-agent test:** deploy to the development environment, install/upgrade the app, and verify assignment, @mention, Rovo Chat, task polling, cancellation and user-permission enforcement using sample issues.
4. **Hub integration:** connect read-only access to normalised Seepsight findings and evidence only after the API, tenant linking and company isolation are deployed and verified.
5. **Procurement workflow:** test a real procurement investigation end-to-end before considering any write actions.
6. **Optional native Rovo agent:** assess a separate `rovo:agent` with custom prompt and read-only Forge actions if it adds value beyond the Assignable Agent. Do not confuse this with the Assignable Agent deliverable.

## Current blockers and deployment gates

- No verified public HTTPS host for the remote A2A service.
- No deployed A2A JSON-RPC endpoint or task store.
- No verified installation lifecycle or tenant mapping flow.
- The Seepsight API is not deployed. A read-only latest-findings retrieval helper exists in the backend, but its production behaviour has not been verified against a deployed service and real company workspaces.
- The Forge manifest contains the registered Seepsight app ID, but it has no `rovo:agentConnector`, remote, or endpoint module yet.

Do not add a placeholder remote URL or claim the agent is available in Jira until the service is deployed, FIT validation is tested, and the manifest points to the verified endpoint.

## Official references

- Rovo Agent Connector: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent-connector/
- Integrate remote agents with Jira: https://developer.atlassian.com/platform/forge/remote-agents-in-jira/
- Rovo Agent: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/
- Existing Seepsight API contract: [SEEPSIGHT_INTEGRATION_CONTRACT.md](SEEPSIGHT_INTEGRATION_CONTRACT.md)


## Implementation progress (2026-12-02)

- Added `backend/app/rovo_agent.py` with the evidence-bound procurement instructions, Jira invocation-context extraction, a sample-stage response builder, and tenant/user/installation-scoped task IDs.
- Added authenticated `POST /a2a/json-rpc` in `backend/app/main.py`. The route validates the Forge Invocation Token, resolves the invoking Jira user through the signed `appUserToken` and Jira `/myself` API, and currently handles `SendMessage`, `GetTask`, and `CancelTask`.
- Added `POST /atlassian/installed` and `POST /atlassian/upgraded` lifecycle handlers. They verify the signed site/app/installation context and record the Jira installation without creating a Seepsight company link.
- Tasks are stored in the existing Firestore project under `_rovo_agent_tasks`, keyed by a SHA-256 digest of Jira cloud, user, installation and task IDs. Reads are scoped to the same identity.
- `SendMessage` verifies the Jira user's identity, resolves an active company membership, and then retrieves up to 50 allowlisted findings from that company's latest completed analysis. It applies literal keyword overlap to select up to 10 findings; this is not semantic search or an LLM assessment. If membership cannot be verified, it returns an unlinked response without accessing company findings. It does not change Jira records. The retrieval is synchronous, so `SendMessage` returns a completed task and `GetTask` returns the persisted result.
- Added unit tests for task shape, task privacy, polling, cancellation behaviour and unsupported methods.
- Added `.github/workflows/backend-tests.yml` to run backend pytest checks on relevant pushes and pull requests.

### Remaining before Jira can invoke the agent

- Run and review the backend CI test result.
- Add the Forge trigger and endpoint declarations for the verified installation/upgrade handlers, once a real remote host is available; implement administrator tenant configuration.
- Deploy the A2A service to a verified HTTPS host.
- Add the Forge `rovo:agentConnector`, remote, endpoint, trigger and least-privilege scopes using that real host.
- Install/upgrade the Forge app and test assignment, @mention and Rovo Chat on `seepsight.atlassian.net`.
- After deployment, verify the read-only findings path against a development workspace and test company isolation, empty analyses, no-match cases and stale data before describing it as production-ready. Add an LLM only if a no-cost, approved provider and evidence-grounding safeguards are available.

The A2A route is source code only at this stage; it is not deployed or reachable by Jira.


### Rovo user identity verification

Rovo A2A requests must not assume the FIT `principal` claim exists: Atlassian documents that claim as UI-module context. The A2A endpoint therefore validates the FIT for app/site/installation, then uses the signed `app.apiBaseUrl` claim and the `x-forge-oauth-user` token to call Jira `GET /rest/api/3/myself`. The returned `accountId` is used to scope the private task record.

When the connector is added to `manifest.yml`, its A2A endpoint must enable `auth.appUserToken` and the manifest must request Forge scope `read:app-user-token` plus Jira scope `read:jira-user`. The lifecycle endpoints must not request an end-user token because installation/upgrade events have no user session. The remote must never log or persist the bearer token. Do not use the app system token for user-owned issue reads.


## Cloudflare migration decision (2026-12-02)

This section supersedes the earlier deployment assumption that the Rovo backend must read Firestore directly or use AWS-to-Google Workload Identity Federation.

- **Primary Rovo hosting route:** Cloudflare Workers Free + Cloudflare D1 Free.
- **AWS:** the existing Lambda/API Gateway/IAM/CloudWatch template and Python backend are retained in the repository as a paused alternative. No AWS resources have been created.
- **Google Cloud:** Cloud Run and Workload Identity Federation are not part of this deployment route. Do not enable Google Cloud billing for this work.
- **Hub boundary:** the existing Streamlit Hub publishes only a saved, completed, allowlisted findings snapshot to the Worker when a company administrator explicitly clicks Sync. The Hub's current Firebase Authentication and Firestore company/workspace store remain in place for now; they are not used by the new Rovo Worker or D1 task store. Removing Firebase from the Hub itself would be a separate migration.
- **Cloudflare D1:** stores tenant mappings, hashed Hub credentials, one-time Jira pairing codes, active Jira links, latest findings snapshots, audit events, and A2A tasks.
- **Pairing:** the Hub integration page provisions/rotates a D1 tenant credential for the verified company, uses it for the immediate request, and discards the plaintext. D1 stores only the credential hash. It issues a 10-minute one-time pairing code; the Forge pairing endpoint verifies FIT plus the signed-in Jira user token against Jira /myself.
- **Agent identity:** the Worker verifies Atlassian FIT signatures against Atlassian JWKS. For Rovo messages, it resolves the actual Jira account using the supplied user token and Jira `/myself` endpoint. It fails closed if the user is not explicitly paired to a Seepsight tenant.
- **Evidence scope:** the Hub sync contains finding summaries only, not raw procurement source documents. Rovo uses literal keyword overlap against the latest synced snapshot; this is not semantic search or an LLM.
- **Current implementation:** Worker, D1 schema, bootstrap tenant provisioning, credential rotation, one-time pairing and unlinking, findings ingestion, A2A handlers, unit tests, deployment runbook, Jira admin pairing/configuration UI, Forge Rovo connector manifest, and Hub Integrations page changes have been committed. Cloudflare Worker CI has passed; the latest Forge CI is being checked.
- **Still not live:** no Cloudflare account resources or database have been created, no Worker URL exists, the fixed Forge remote still contains a deployment-blocking example URL, and live Jira/Rovo tests have not been run. The connector module and admin pairing UI are present in source.

### Deployment readiness gates

1. Confirm Cloudflare Worker CI and Forge CI results.
2. Finish D1 integration tests for concurrent one-time pairing, tenant isolation, revoked links, and A2A task access.
3. Confirm the Streamlit Hub's Python tests and the integration page's secret handling.
4. User signs into Cloudflare Free and creates the D1 database; do not select a paid plan or add paid products.
5. Deploy the Worker and set its two server-side secrets.
6. Add the resulting Worker URL to Streamlit server-side secrets and test tenant provisioning, pairing-code generation, and findings sync.
7. Add the real Worker URL as the Forge remote/egress destination and register `rovo:agentConnector`; never use a placeholder URL.
8. Install and test assignment, @mention, Rovo Chat, findings retrieval, task polling, and tenant isolation in the development Jira site.

Do not call this complete or live until all deployment gates and live Jira tests pass.

## Superseding implementation status — 2 December 2026

This section supersedes earlier statements in this document that the Forge manifest has no connector or that Hub credentials are persisted encrypted in Firestore.

### Current selected architecture

- Rovo backend: Cloudflare Workers Free + D1 Free.
- AWS Lambda/API Gateway/IAM/CloudWatch code remains in the repository, untouched and paused. No AWS resources have been created.
- Google Cloud Run and Workload Identity Federation are not used by this backend. The existing Streamlit Hub still uses Firebase Authentication and Firestore for sign-in and company workspaces; that is not being rewritten in this migration.
- The Hub publishes only the latest saved, completed, allowlisted findings snapshot after a company owner/admin clicks Sync. Raw purchase orders, invoices, receipts and source datasets are not sent.
- D1 stores company-to-tenant mappings, hashed Hub credentials, one-time pairing codes, Jira links, findings snapshots, audit events and A2A tasks.
- The Hub provisions/rotates a tenant credential with its server-side bootstrap secret, uses the plaintext credential only for the immediate API request, and discards it. D1 stores only its hash; no plaintext credential or additional integration-secret record is saved in Firestore.

### Implemented in source

- cloudflare/src/index.ts: tenant provisioning, credential rotation, one-time pairing, findings ingestion, Jira link status and A2A JSON-RPC handlers.
- cloudflare/src/forge-auth.ts: verifies Forge FIT signatures against Atlassian JWKS and reads the documented app.installation.id and installation context claims. Rovo requests use the x-forge-oauth-user token and Jira /myself to resolve the actual invoking user.
- cloudflare/schema.sql: D1 tenant, credential, pairing, Jira link, findings, audit and task tables.
- pages/integrations.py in the Seepsight Hub: owner/admin-only provisioning, pairing-code generation and sync of completed allowlisted findings.
- Forge manifest.yml: registers rovo:agentConnector as **Seepsight Procurement**, declares A2A 1.0 JSON-RPC, a Jira admin pairing page, and a fixed Cloudflare remote. Its current example URL is intentionally blocked by the guarded deployment script until the real Worker URL is inserted.
- static/config: Jira admin pairing UI that consumes the Hub's one-time code through a Forge Remote invocation.
- cloudflare/DEPLOYMENT.md: no-cost Cloudflare Free runbook.

### Agent behaviour limitation

The current Rovo Worker is read-only and performs literal keyword overlap against the latest synced findings snapshot. It does not use an LLM or semantic retrieval. It must describe matches as indicators, not confirmed losses, and must not claim to have modified Jira issues. Streaming is disabled; the synchronous A2A flow returns completed tasks and supports task polling for stored results.

### Verified checks

- Cloudflare Worker CI passed, including dependency audit, D1 schema validation, TypeScript type-check and unit tests. The latest verified successful Worker run also included the cross-tenant pairing race guard.
- Forge CI previously passed for the pre-connector baseline. The newer run that includes the connector manifest and pairing UI must be checked after its completion; a previous run failed because a security-contract test had not yet been updated for the newly required read:app-user-token scope and because the Forge bridge dependency needed a security patch.
- Live Atlassian FIT/A2A invocations have not yet been tested. No Cloudflare Worker or D1 database has been deployed or created.

### Remaining gates before deployment

1. Confirm the latest Forge CI run passes with the updated @forge/bridge dependency and read:app-user-token scope.
2. Add D1 integration tests for concurrent pairing redemption, tenant isolation, revoked links, credential rotation and task access.
3. Confirm the Seepsight Hub repository checks and verify the Integrations page with the actual saved analysis schema.
4. The user creates the Cloudflare D1 database and Worker only on the Free plan. Stop if a payment method or upgrade is required.
5. Set Worker secrets through Wrangler, deploy, and verify /healthz.
6. Add the resulting URL to Streamlit server-side secrets and test provisioning, pairing-code generation and findings sync.
7. Replace the fixed Forge remote's example URL with the real workers.dev URL, run the guarded development deployment, pair the Jira site through the admin page, and run live assignment, @mention, Rovo Chat, task polling and tenant-isolation tests.

Do not describe the connector as live or marketplace-ready until the live Jira tests pass.


### Fixed remote deployment choice

The backend is a single Seepsight SaaS service shared across customer installations, so the Forge manifest now uses a static remote instead of customer-managed egress. This follows Atlassian's guidance to use static remotes when the destination is fixed. The Jira admin page only pairs/unpairs the signed-in account; it does not ask each Jira customer to configure a backend URL. The manifest's example URL is a deliberate blocker until the actual Cloudflare Worker URL exists. The `npm run deploy:dev` script refuses deployment while the example URL or D1 database placeholder remains, and always deploys to the Forge development environment.
