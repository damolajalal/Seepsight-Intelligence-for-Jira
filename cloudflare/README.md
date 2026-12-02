# Seepsight Rovo Worker (Cloudflare Free)

This directory contains the external A2A backend for the Forge-registered **Seepsight Procurement** agent. It is separate from the retained AWS Lambda template and does not require Google Cloud Run or Workload Identity Federation. The existing Streamlit Hub still relies on Firebase Authentication and Firestore for sign-in and company workspace records; this change does not remove those existing Firebase dependencies.

## Current endpoints

- `GET /healthz`: liveness only.\n- `GET /readyz`: readiness; checks required secrets and D1 schema tables without revealing configuration.
- `POST /api/v1/admin/tenants`: bootstrap-token protected tenant creation/credential rotation, bound to a verified Seepsight company ID supplied by the authenticated Hub server.
- `POST /api/v1/hub/pairing-codes`: tenant-admin protected, one-time 10-minute Jira pairing code.\n- `GET /api/v1/hub/status`: tenant-admin protected count of paired Jira accounts and latest findings sync metadata.\n- `POST /api/v1/hub/revoke-all`: tenant-admin emergency revocation of every active Jira account link for the company.
- `POST /api/v1/jira/pair`: FIT-verified, signed-in Jira account pairing; verifies the Forge user token against Jira `/myself`.
- `GET /api/v1/jira/context`: current linked workspace status.
- `POST /api/v1/jira/unlink`: authenticated self-service revocation of the current Jira account link.
- `POST /api/v1/hub/findings`: accepts only a completed, bounded, allowlisted findings snapshot after verifying a tenant-specific Hub credential.
- `POST /a2a/json-rpc`: verifies the Atlassian Forge Invocation Token, resolves the actual Jira user through Atlassian's API using the Forge user token, checks the explicit tenant/Jira link, and handles A2A `SendMessage`, `GetTask`, and `CancelTask`.

## Forge registration

The Forge manifest registers `rovo:agentConnector` as **Seepsight Procurement**, declares A2A 1.0 JSON-RPC, includes a Jira admin configuration page, and adds a project-level pairing page so each authorised Jira user can link their own account.

The remote is static because every Seepsight customer uses the same backend. Its current `baseUrl` is a deliberate placeholder (`https://seepsight-rovo-api.example.workers.dev`) until the user's Cloudflare Worker is created. Replace it with the exact HTTPS `workers.dev` URL printed by Wrangler before deploying the Forge app. Do not deploy while the placeholder remains. No customer-managed remote permission is enabled.

Cloudflare D1 is external to Atlassian; procurement findings stored there are governed by Cloudflare's data location and security controls, not by an assumption of Atlassian-hosted data residency.

## Free-plan guardrails

- Use Cloudflare Workers Free and D1 Free only.
- Never select Workers Paid, paid add-ons, paid observability, or paid storage.
- Do not add custom domains; use the provided `workers.dev` hostname.
- Keep request and result sizes bounded.
- Free-plan hard limits may reject work until the quota resets. Do not upgrade to resolve a limit.
- Do not deploy until the pairing and tenant-provisioning workflow is complete and tests pass.

## Implemented

- Bootstrap-protected, idempotent tenant provisioning and Hub credential rotation.
- One-time Jira pairing codes and server-side Jira user verification.
- Tenant-scoped findings ingestion from the Hub's latest saved completed analysis.\n- Authenticated Hub status for paired Jira accounts and latest sync.\n- Company-admin emergency revoke-all control with a two-step confirmation.
- D1 tenant, credential, pairing, Jira link, findings, audit and task tables.
- A2A request authentication and synchronous `SendMessage`, `GetTask`, and `CancelTask` handling.
- A2A task response objects aligned to the Jira A2A 1.0 task shape.
- Tenant and installation checks, including protection against concurrent cross-tenant Jira link transfer.
- Bounded per-tenant retention: latest findings snapshot, 100 tasks and 500 audit events.
- Worker HTTP/auth tests, D1 schema validation, type-checking and dependency audit.
- Jira admin pairing UI, regular-user project pairing UI, and Forge manifest connector registration.
- Seepsight Hub Integrations page that provisions a company tenant, generates pairing codes and syncs only allowlisted findings.

## Remaining implementation gates

- Confirm the latest Forge CI result after the manifest, pairing UI and bridge dependency updates.
- Add D1 integration tests for concurrent code redemption, tenant isolation, revoked links, credential rotation and task access.
- Verify the exact Forge FIT and Rovo A2A payloads with live Atlassian test invocations.
- Add the real D1 database ID to `wrangler.toml` only after the user creates the database on the Free plan.
- Set `BOOTSTRAP_TOKEN` and `HUB_INGESTION_PEPPER` using Wrangler secrets; never commit values.
- Deploy only after all tests pass, replace the fixed remote's example baseUrl with the actual Worker URL, and run live pairing/agent tests.

## Intelligence and reasoning status

The active agent uses deterministic procurement-domain concept expansion and weighted lexical retrieval against the latest synced findings. This is an explainable semantic-retrieval baseline, not an embedding model or LLM.

A provider-independent LLM contract exists in `src/reasoning.ts`, with an optional Cloudflare Workers AI adapter in `src/cloudflare-ai-provider.ts`. The adapter sends only the selected, already-authorised findings and validates model citations against those findings. It fails closed on malformed output or provider errors. The default candidate is `@cf/meta/llama-3.1-8b-instruct-fp8-fast`, selected from Cloudflare's current model pricing catalogue. Older non-fast Llama 3.1 8B model IDs are deprecated. Free-plan inference is limited by the shared 10,000-Neuron daily allocation, so the model remains opt-in and must fall back safely when quota is exhausted. Cloudflare documents a 10,000-Neuron daily free allocation for Workers AI; requests beyond that fail on Workers Free rather than requiring an automatic upgrade. Some models require paid billing and must not be selected. The AI binding is deliberately NOT present in `wrangler.toml`, so no model can be called by the deployed Worker yet. No API key, model binding, paid service, or outbound model request is configured. Before activation, explicitly review Cloudflare's data handling, model terms, account eligibility, and current model availability; do not send customer procurement data externally without customer authorisation.

## AI data handling

Cloudflare states that standard Workers AI inference has zero data retention after processing and that customer content is not used to train its models. This does not remove the need for customer authorisation, model-license review, and careful control of logs or any separately enabled stateful features.

## Local checks

```sh
npm install
npm run typecheck
npm test
```

Do not commit `.dev.vars`, API tokens, pairing codes, or customer data.
