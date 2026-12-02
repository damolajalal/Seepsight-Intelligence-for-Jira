# Seepsight Rovo Worker (Cloudflare Free)

This directory is a separate deployment target. It does not replace or delete the existing AWS Lambda template or Python backend.

## Current endpoints

- `GET /healthz`: liveness only.
- `POST /api/v1/hub/findings`: accepts a completed, bounded, allowlisted findings snapshot after verifying a tenant-specific Hub credential.
- `POST /a2a/json-rpc`: verifies the Atlassian Forge Invocation Token, resolves the actual Jira user through Atlassian's API using the Forge user token, checks the explicit tenant/Jira link, and handles A2A `SendMessage`, `GetTask`, and `CancelTask`.

## Free-plan guardrails

- Use Cloudflare Workers Free and D1 Free only.
- Never select Workers Paid, paid add-ons, paid observability, or paid storage.
- Do not add custom domains; use the provided `workers.dev` hostname.
- Keep request and result sizes bounded.
- Free-plan hard limits may reject work until the quota resets. Do not upgrade to resolve a limit.
- Do not deploy until the pairing and tenant-provisioning workflow is complete and tests pass.

## Implemented in the initial scaffold

- Bootstrap-protected tenant provisioning (`POST /api/v1/admin/tenants`).
- Tenant-admin credential issuance and one-time pairing code generation (`POST /api/v1/hub/pairing-codes`).
- One-time Jira pairing (`POST /api/v1/jira/pair`) after FIT verification and live Jira user resolution.
- Linked-account status (`GET /api/v1/jira/context`).
- Tenant-scoped completed findings ingestion (`POST /api/v1/hub/findings`).
- A2A `SendMessage`, `GetTask`, and `CancelTask` handlers with tenant and installation checks.
- D1 tables for tenants, credentials, pairing codes, Jira links, findings, audit events, and A2A tasks, with bounded per-tenant retention (latest findings snapshot, 100 tasks, 500 audit events).
- Unit tests for Worker HTTP boundaries, CORS, and malformed/unsupported FITs.

## Remaining implementation gates

- Complete the Seepsight Hub integration so authenticated company administrators can provision/link their tenant, generate a pairing code, and publish the latest completed analysis to the Worker.
- Add D1 integration tests for one-time code redemption, concurrent redemption, tenant isolation, revoked links, and A2A task access.
- Verify the exact Forge FIT and Rovo A2A payloads against live Atlassian test invocations before enabling the connector.
- Add the actual D1 database ID to `wrangler.toml` only after the user creates the database on the Free plan.
- Set `BOOTSTRAP_TOKEN` and `HUB_INGESTION_PEPPER` using Wrangler secrets; never commit values.
- Register the real Worker URL in Forge only after deployment.

## Local checks

```sh
npm install
npm run typecheck
npm test
```

Do not commit `.dev.vars`, API tokens, pairing codes, or customer data.
