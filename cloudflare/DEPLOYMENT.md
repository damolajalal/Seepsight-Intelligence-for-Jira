# Cloudflare Free deployment runbook

This is the deployment route for the Jira/Rovo backend. It is separate from the retained AWS Lambda template. Do not deploy both.

## Cost and account guardrails

- Select and remain on the Cloudflare Free plan.
- Do not activate Workers Paid, add paid products, purchase a domain, enable paid observability, or enter a paid upgrade flow.
- Use the default `workers.dev` hostname.
- Workers and D1 Free quotas are hard limits. If a limit is reached, pause and wait for reset; do not upgrade.
- Creating a Cloudflare account and following these commands must not require activating a paid plan. If Cloudflare asks for payment or an upgrade, stop and report the screen.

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

Generate three independent secrets. Do not reuse passwords or commit the values:

- `BOOTSTRAP_TOKEN`: at least 32 random bytes.
- `HUB_INGESTION_PEPPER`: at least 32 random bytes, independent of the bootstrap token.
- `encryption_key`: a Fernet key for encrypting each company's Hub credential in Streamlit's server-side secrets.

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
https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/healthz
```

It should return `{"status":"ok","service":"seepsight-rovo-api"}`.

## Streamlit Hub settings

Add these values to the existing Streamlit app's server-side Secrets, not to source code or browser JavaScript:

```toml
[cloudflare]
base_url = "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev"
bootstrap_token = "THE_SAME_BOOTSTRAP_TOKEN_SET_ON_THE_WORKER"
encryption_key = "GENERATED_FERNET_KEY"
```

The Hub's Integrations page will then provision a separate D1 tenant for the authenticated company, save its Hub credential encrypted in that company's existing private integration record, generate one-time Jira pairing codes, and publish only the latest saved findings when an administrator clicks Sync.

**Existing Hub dependency note:** the Streamlit Hub currently uses Firebase Authentication and Firestore for company sign-in and workspace persistence. This migration removes Google Cloud Run, Google Workload Identity Federation, and Firestore from the new Jira/Rovo backend; it does not yet rewrite the existing Hub's identity and workspace database. No new Google Cloud billing is needed for this integration. If the goal changes to remove Firebase itself, that is a separate, larger migration.

## After Worker deployment

1. Confirm the health endpoint.
2. Configure the Streamlit secrets above.
3. Open Seepsight → Integrations as a company owner/admin.
4. Set up the company Jira connection.
5. Generate a one-time pairing code.
6. Add the actual Worker URL as a Forge Remote and permitted egress host.
7. Add the Forge resolver UI for pairing and the `rovo:agentConnector` manifest module using that real endpoint.
8. Install the updated Forge app in the development Jira site and test pairing, Rovo assignment, @mentions, Rovo Chat, and findings retrieval.

Do not register a placeholder URL in Forge. Do not claim Rovo is live until the actual A2A endpoint has passed these tests.
