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

## Remaining implementation gates

- Create a tenant provisioning and one-time Jira pairing flow.
- Add integration tests for FIT verification, cross-tenant isolation, revoked links, ingestion credentials, and A2A JSON-RPC.
- Connect the Seepsight Hub to publish completed findings snapshots.
- Add a real D1 database ID to `wrangler.toml` only after the user creates the database in the Free plan.
- Configure secrets with Wrangler only after a secure tenant provisioning flow is implemented.
- Register the real Worker URL in Forge only after deployment.

## Local checks

```sh
npm install
npm run typecheck
npm test
```

Do not commit `.dev.vars`, API tokens, pairing codes, or customer data.
