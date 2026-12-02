# Cloudflare Free deployment runbook

This is the deployment route for the Jira/Rovo backend. It is separate from the retained AWS Lambda template. Do not deploy both.

## Cost and account guardrails

- Select and remain on the Cloudflare Free plan.
- Do not activate Workers Paid, add paid products, purchase a domain, enable paid observability, or enter a paid upgrade flow.
- Use the default `workers.dev` hostname.
- Workers and D1 Free quotas are hard limits. If a limit is reached, pause and wait for reset; do not upgrade.
- Creating a Cloudflare account and following these commands must not require activating a paid plan. If Cloudflare asks for payment or an upgrade, stop and report the screen.
- The Forge manifest uses a static remote because all Seepsight customers use the same backend. The current base URL is an explicit placeholder and must be replaced with the real Worker URL before Forge deployment.

## Published Free-plan limits to observe

- Workers Free: 100,000 requests per day and 10 ms CPU time per invocation.
- D1 Free: 10 databases per account, 500 MB per database, 5 GB total account storage, 5 million rows read per day, and 100,000 rows written per day.
- D1 Free Time Travel retention: 7 days.
- Daily D1 limit enforcement causes queries to fail until the quota resets; do not upgrade to continue.

The Worker intentionally caps each findings sync at 100 findings and prunes old snapshots, tasks, pairing codes, revoked credentials, and audit events to control CPU and storage. These published quotas are limits, not a promise of unlimited capacity.

## What the first deployment creates

- One Cloudflare Worker named `seepsight-rovo-api`.
- One Cloudflare D1 database named `seepsight-rovo`.
- No AWS resources, Google Cloud Run services, Google WIF provider, or paid AI service.

## Deployment steps

Run these commands from the `cloudflare` directory after signing in to a Cloudflare Free account:

```bash
npm install
npx wrangler login
npx wrangler d1 create seepsight-rovo
```

Wrangler returns a database UUID. Replace only the `database_id` placeholder in `wrangler.toml` with that UUID. Keep the database name and binding as `seepsight-rovo` and `DB`.

Create the schema remotely:

```bash
npx wrangler d1 execute seepsight-rovo --remote --file=./schema.sql
```

Generate two independent secrets. Do not reuse passwords or commit the values:

- `BOOTSTRAP_TOKEN`: at least 32 random bytes.
- `HUB_INGESTION_PEPPER`: at least 32 random bytes, independent of the bootstrap token.


Set the Worker secrets:

```bash
npx wrangler secret put BOOTSTRAP_TOKEN
npx wrangler secret put HUB_INGESTION_PEPPER
```

Deploy the Worker:

```bash
npx wrangler deploy
```

Wrangler prints the HTTPS `workers.dev` URL. Verify only the liveness endpoint:

```text
https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/readyz
```

It should return `{"status":"ready","service":"seepsight-rovo-api"}` only after D1 schema and both Worker secrets are configured.

## Streamlit Hub settings

Add these values to the existing Streamlit app's server-side Secrets, not to source code or browser JavaScript:

```toml
[cloudflare]
base_url = "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev"
bootstrap_token = "THE_SAME_BOOTSTRAP_TOKEN_SET_ON_THE_WORKER"
```

The Hub's Integrations page will then provision/rotate a D1 tenant credential for the currently authenticated company, use it immediately to generate a one-time Jira pairing code or publish the latest saved findings, and discard the plaintext credential after the request. D1 stores only the credential hash. Server-issued Hub administrator credentials expire after 15 minutes and overlap briefly to support concurrent Hub actions. Each server-issued Hub administrator credential expires after 15 minutes; overlapping credentials remain valid during that short window so simultaneous Hub actions do not invalidate one another. No plaintext credential is persisted, and no additional Firestore integration-secret record is created.

**Existing Hub dependency note:** the Streamlit Hub currently uses Firebase Authentication and Firestore for company sign-in and workspace persistence. This migration removes Google Cloud Run, Google Workload Identity Federation, and Firestore from the new Jira/Rovo backend; it does not yet rewrite the existing Hub's identity and workspace database. No new Google Cloud billing is needed for this integration. If the goal changes to remove Firebase itself, that is a separate, larger migration.

## After Worker deployment

1. Confirm the health endpoint.
2. Add the Cloudflare Worker URL and bootstrap token to the Streamlit Hub's server-side Secrets.
3. Replace the example `baseUrl` for `seepsight-cloudflare` in the Forge `manifest.yml` with the exact HTTPS `workers.dev` URL printed by Wrangler. Do not use a custom domain.
4. Run `npx forge lint` and the repository checks again. Confirm the manifest no longer contains `example.workers.dev`.
5. Use `npm run deploy:dev`. This guarded command blocks deployment if the Worker URL or D1 database ID is still a placeholder, and it always deploys to the Forge development environment.
6. Install/upgrade the app in the development Jira site. The development site must have Rovo enabled, and the user testing the agent must be an app contributor.
7. Open Seepsight → Integrations as a company owner/admin, generate a one-time pairing code, then enter it in the Jira project → Connect Seepsight page. Jira administrators can also use Manage Apps → Seepsight Procurement configuration.
8. Return to Seepsight → Integrations and sync the latest saved completed findings.
9. Test agent assignment, @mentions, Rovo Chat, task polling, findings retrieval, individual unlinking, company-admin revoke-all and tenant isolation.

The Rovo connector changes the app system user's mentionability: the app system user is no longer mentionable and the Rovo agent identity becomes mentionable. Review and accept this expected behaviour change when the Forge CLI prompts during development deployment.

Do not deploy to production at this stage. Do not claim Rovo is live until the actual A2A endpoint has passed these live Jira tests.
