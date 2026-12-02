# No-cost backend decision: Cloudflare Workers + D1

Status: architecture selected for implementation. No Cloudflare resources have been created or deployed.

## Decision

Pause the AWS Lambda/API Gateway deployment route and remove Google Cloud, Firebase Admin, Firestore, and Google Workload Identity Federation as dependencies of the Jira/Rovo backend.

Use Cloudflare Workers (Free plan) for the public HTTPS A2A endpoint and Cloudflare D1 (Free plan) for the Jira integration's tenant links, pairing records, authorised findings snapshots, audit events, and A2A task state.

Keep the existing Seepsight Streamlit Hub and Forge/Jira app. The Hub remains the procurement analysis and evidence producer. The new Cloudflare service is the secure integration boundary between the Hub and Jira/Rovo.

## Why this option

- No Google Cloud billing or Google Workload Identity Federation is required.
- Cloudflare documents a Workers Free allowance of 100,000 requests/day and a 10 ms CPU limit per invocation.
- Cloudflare documents D1 Free limits of 10 databases, 500 MB per database, 5 GB total account storage, 5 million rows read/day, and 100,000 rows written/day.
- Free-plan limits are hard limits: when daily D1 limits are reached, queries fail until reset rather than requiring an automatic paid upgrade.
- Remain on the Workers Free plan. Never enable Workers Paid or add paid products for this project.

These are published limits, not a guarantee of unlimited availability. The implementation must stay within them and fail safely when a limit is reached.

## Target architecture

```text
Seepsight Streamlit Hub
  |  authenticated, tenant-scoped findings sync
  v
Cloudflare Worker (HTTPS)
  |-- Hub ingestion endpoint
  |-- Rovo A2A 1.0 JSON-RPC endpoint
  |-- Forge Invocation Token verification (Atlassian JWKS)
  |-- pairing, tenant checks, task handling
  v
Cloudflare D1
  |-- companies / tenant workspaces
  |-- hashed integration credentials and Jira links
  |-- latest completed findings snapshot
  |-- audit events and A2A task records
  ^
  |
Atlassian Forge app -> Jira / Rovo agent connector
```

## Required security design

1. Verify every Forge Invocation Token signature against Atlassian's published JWKS. Validate issuer, audience, expiry, app ID, installation ID, and Jira cloud ID. Resolve the actual Jira user with the signed `x-forge-oauth-user` token and Jira `/myself`; do not assume the optional FIT `principal` claim is present. Never trust tenant identity supplied by the request body.
2. Pair a Jira user to a Seepsight workspace only through a short-lived, single-use pairing flow initiated by an authenticated workspace administrator.
3. Scope every Jira link, task, finding query, and audit event by tenant ID, Jira cloud ID, Jira account ID, and app installation ID as appropriate.
4. Give the Hub a tenant-specific ingestion credential. Store only its cryptographic hash in D1. Return the random credential once over HTTPS to the authenticated Hub server for its immediate operation; do not persist or log the plaintext. Credentials expire after 15 minutes and overlap briefly to avoid invalidating concurrent Hub actions.
5. Accept only completed, allowlisted findings from the Hub. Do not ingest raw procurement documents or unrestricted records by default.
6. Use parameterised D1 queries, bounded result sizes, strict request-size limits, and explicit CORS rules. CORS is not authentication. A dedicated distributed rate limiter is not implemented yet and remains a production hardening item; do not imply that CORS provides rate limiting.
7. Do not put API credentials, tokens, pairing codes, or procurement evidence in logs.
8. Fail closed if identity, tenant membership, or D1 access cannot be verified.
9. Keep the Rovo agent evidence-grounded. The current deterministic keyword matching is not an LLM; do not describe it as generative AI until a genuinely free, approved inference provider is separately verified.

## Migration work

1. Implement a small TypeScript Cloudflare Worker using the A2A 1.0 JSON-RPC contract already used by the Rovo connector design.
2. Port Forge FIT verification and the existing tenant/pairing safeguards to the Worker.
3. Create the D1 schema and parameterised repository functions for tenant links, pairing, findings snapshots, audit events, and A2A tasks.
4. Add a tenant-scoped Hub-to-Worker findings sync contract and update the Streamlit Hub to publish only completed, allowlisted findings. The current Hub integration page, tenant provisioning, status, pairing, and sync handlers are implemented in source.
5. Add tests for token validation, replay/expiry, cross-tenant isolation, revoked links, ingestion authentication, A2A methods, and limit/error handling. Current CI covers Worker type-checking, D1 schema validation, HTTP/auth boundary tests, and static security contracts; full live D1 concurrency and cross-tenant integration tests remain a deployment gate.
6. Only after code and tests are ready, guide the user through creating a Cloudflare Free account and deploying the Worker and D1 database. Do not ask for a card or select a paid plan. Stop if the dashboard requires a paid upgrade or payment.
7. The Forge remote, A2A endpoint, `rovo:agentConnector`, and Jira pairing UI are now present in source with a deliberately invalid example Worker URL. Replace it only after a real Free-plan Worker URL exists, then install and test Rovo in the development Jira site.

## Explicitly paused

- AWS Lambda/API Gateway deployment: paused; no AWS resources created.
- Google Cloud Run, Google WIF, Firebase Admin, and Firestore access from this Jira backend: removed from the new target design.
- No paid AI inference provider, paid database, paid hosting, or paid Cloudflare plan.
- No production deployment until tenant isolation and authentication tests pass.

## Important boundary

The existing Seepsight Hub may still have its own historical Google/Firebase implementation. This decision does not modify or delete that project data. The Jira integration must not depend on Google. Instead, the Hub will explicitly publish the minimum completed findings needed by Jira to the new tenant-scoped Cloudflare store. This sync path must be built and tested before claiming live procurement evidence is available in Rovo.
