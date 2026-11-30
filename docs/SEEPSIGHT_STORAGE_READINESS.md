# Seepsight Storage Readiness Review

**Purpose:** Record what the current Seepsight source code already provides before implementing the Seepsight-to-Jira/Rovo connection.

**Review basis:** Source inspection of the `main` branch of `damolajalal/seepsight` on 30 November 2026. This is a code review, not a live Firebase permission test or deployment verification.

## Executive finding

Seepsight does **not** need a new persistence layer designed from scratch. The repository already contains substantial Firebase Authentication and company-scoped Firestore persistence code, including storage for uploaded files, source and normalized procurement records, mappings, analysis workspaces, findings, cases and audit events.

However, the currently checked-in Streamlit application deliberately forces **session-only demonstration mode**. The durable storage implementation is present in the codebase but the current upload flow is routed around it. The Jira integration must not treat the public Streamlit demo as a production data API.

## Verified existing capabilities

| Area | Existing implementation | Important boundary |
|---|---|---|
| Identity | `seepsight/auth.py` signs users in through Firebase Authentication and verifies email. The authenticated flow verifies Firebase ID tokens through Firebase Admin. | This is Streamlit session authentication, not yet a Jira-to-Se epsight service credential. |
| Company membership | `seepsight/company_store.py` creates and resolves company and member records in Firestore. | The current initial model associates a user's first company with that user's Firebase UID. |
| Tenant authorization | `seepsight/firestore_db.py` verifies the Firebase identity and resolves active membership before accessing a company-scoped Firestore reference. Owner-only helpers protect connection-profile management. | A future HTTP integration must preserve these checks and must not trust a caller-supplied company ID. |
| Uploaded datasets | Firestore functions save company dataset metadata, original file bytes in chunks, source records and normalized records. | The active Connect page currently bypasses these durable writes in demo mode. |
| Column mappings | Company-scoped mapping save/read functions already exist. | Confirmed mappings should remain associated with their dataset and analysis provenance. |
| Analysis workspaces | `seepsight/workspace.py` contains persistence and restoration logic. `firestore_db.py` stores analysis workspace revisions and analysis result records. | Current app-level demo flags prevent the normal upload flow from using the durable workspace path. |
| Cases and history | `seepsight/case_store.py` stores company-scoped case state and append-only activity history. | Jira investigations should link to Seepsight finding IDs; Jira status must not silently overwrite detector results. |
| Audit events | Company-scoped audit event helpers exist and filter credential-like fields from audit details. | The new integration needs explicit events for export, retrieval, link creation and revocation. |

## Current demonstration-mode gates

The following source-level controls were verified:

1. In `app.py`, authenticated sessions set `seepsight_demo_mode = True`, clear workspace-related Streamlit session keys at session initialisation, and label the workspace as session-only.
2. In `pages/connect.py`, the page sets `seepsight_demo_mode = True` and `DEMO_MODE = True`.
3. The Connect page's active Step 6 builds a session-only workspace. A separate durable-save branch exists behind `not DEMO_MODE`, but it is unreachable while the constant remains true.
4. `workspace.persist()` explicitly retains the pack in Streamlit session state and returns early when demo mode is enabled.

Therefore, the presence of Firestore persistence functions does **not** mean the public Streamlit deployment is currently saving the user's uploaded procurement workspaces. Do not change these demo-mode gates as part of the Jira connector patch without first verifying the deployed Firebase configuration, Firestore permissions, quota and end-to-end persistence.

## Integration implications

- Do not make Forge/Rovo read Firestore directly.
- Do not expose Firebase Admin credentials, service-account JSON, database credentials or raw uploaded files to Jira.
- Do not use the public Streamlit URL as an assumed REST API; no authenticated findings HTTP endpoint was identified in this review.
- Do not trust a `company_id`, finding ID or evidence reference until the service resolves it against the authenticated tenant and verifies that the referenced analysis is complete.
- Export only the minimum approved finding summary and evidence references. Keep raw procurement records in Seepsight unless a user explicitly authorises a narrowly scoped evidence retrieval.
- Preserve the distinction between detector facts (finding type, calculation, source analysis, evidence) and Jira workflow fields (assignee, status, comments, due date).
- Rovo must explain and recommend; authorised people approve case creation, assignments, status changes and resolution.

## Recommended implementation sequence

1. **Validate the existing durable path in a controlled environment.** Confirm Firebase Admin configuration, Firestore availability, tenant-scoped upload and analysis writes, logout/session restoration, and that one company's data cannot be read by another. Use synthetic data.
2. **Define the integration identity model.** Decide how a Jira site/workspace is linked to a Seepsight company, how that link is approved and revoked, and how credentials are rotated. A browser Firebase ID token must not be treated as a permanent Forge secret.
3. **Add a dedicated authenticated service boundary.** Prefer a small server-side HTTPS API that verifies the integration credential, resolves the company from the stored link, checks membership and role, and reads only completed analysis findings through existing tenant-scoped logic.
4. **Add a read-only Forge/Rovo finding retrieval action.** It should accept a finding reference, retrieve a validated minimal payload, and return provenance, evidence references and explicit unavailable-data states.
5. **Add a human-confirmed Jira investigation creation/link action.** Make it idempotent and record the Seepsight finding and analysis IDs in Jira.
6. **Test the full boundary.** Include cross-tenant denial, revoked credentials, incomplete analyses, duplicate handoffs, missing evidence, audit events, and safe handling of unavailable or demo-only data.

## Readiness status

- Existing Firebase identity and company-scoped Firestore primitives: **present in source**.
- Durable dataset and analysis persistence functions: **present in source**.
- Current Streamlit upload flow using durable persistence: **disabled by explicit demo-mode gates**.
- Dedicated authenticated Seepsight findings API: **not identified in this review**.
- Live Jira-to-Se epsight findings retrieval: **not implemented or verified**.
- Production readiness: **not established**; runtime Firebase configuration, permissions, quota and end-to-end behaviour still require testing.

This document is an implementation review, not a claim that any production integration is live.
