# Codegeist 2026 submission pack — Seepsight Intelligence

## Submission positioning

- **Project:** Seepsight Intelligence for Jira
- **Category:** Apps for Business Teams
- **Bonus prize to select:** Best Agents — Rovo/Assignable agents
- **Atlassian requirement:** Forge app integrated with Jira and a native `rovo:agent` module.
- **Submission deadline:** December 22, 2026, 12:00 p.m. Pacific Time.
- **Do not claim:** Teamwork Graph, Atlassian MCP, Marketplace publication, or a production Seepsight API connection. These are not part of the verified current implementation.

## Short description

Seepsight Intelligence turns uploaded procurement records into evidence-linked risk findings and a consolidated Jira investigation. Procurement and finance teams can review supplier exposure, trace findings to source records, and use a native Rovo agent to summarise analysis, search findings, and manage investigation work.

## Problem

Procurement evidence is often fragmented across purchase orders, invoices, receipts, supplier records, requisitions, approvals and payment files. Teams can miss discrepancies or struggle to turn them into accountable follow-up. A risk indicator is not proof of fraud or a confirmed loss; reviewers need the underlying records and a traceable investigation workflow.

## What the app does

1. Provides a Jira global page and project workspace for procurement review.
2. Accepts multiple procurement files in CSV, Excel (.xlsx) and JSON formats.
3. Classifies and correlates datasets using shared procurement references, analyses available fields, and reports missing-data warnings.
4. Produces findings, supplier risk summaries and potential exposure estimates with supporting source references.
5. Stores uploaded analysis and evidence in the relevant Jira project workspace.
6. Creates one consolidated Jira investigation for the selected analysis, rather than one Jira issue per finding.
7. Supports investigation status, assignee search and assignment through Jira permissions.
8. Includes a native Seepsight Procurement Rovo agent with actions for analysis summary, finding search, investigation creation, status retrieval and assignment.
9. Separates uploaded company workspaces from the clearly labelled synthetic demo workspace.

## Technology explanation

Seepsight is built on Atlassian Forge. The Jira global page, project page and issue panel are declared in `manifest.yml`. Custom UI resources are built with the repository's UI build script. Forge resolver functions use the authenticated Jira user context and Jira REST APIs for project and issue operations. Forge KVS stores project-scoped analysis, findings and evidence chunks. The manifest declares the minimum Jira work, Jira user, app storage, Jira write and Rovo chat scopes used by the current features.

The native `rovo:agent` module exposes Seepsight procurement actions as tools that Rovo can invoke. The agent is instructed to use only the selected workspace, label synthetic demo output, cite available evidence references, distinguish potential exposure from confirmed loss, and avoid creating investigations without an explicit request.

## Demo and data integrity

The built-in demo uses synthetic records only. It is not company data and must never be presented as a real supplier finding. The demo fixture contains six individually documented illustrative findings across delivery variance, price movement, process delay, duplicate-invoice indicator, purchase-order fragmentation and approval-evidence gap. The three additional findings are synthetic examples and require human verification within the fictional dataset; they are not claims about real suppliers.

Uploaded company data is analysed only in the Jira project workspace where it is uploaded. Do not imply that this Jira app is currently connected to the separate Seepsight Streamlit production workspace or to a live external procurement API.

All exposure figures are potential exposure estimates based on supplied records, not confirmed losses, savings or recoveries. Reviewers should verify findings against original purchase orders, invoices, receipts, approvals, contracts, payment records and supplier correspondence.

## Judge installation and testing instructions

**Important:** A judge installation link is not ready until the app has been deployed to Forge production and sharing has been enabled in the Atlassian Developer Console. Do not use a development-site URL as a substitute for the official installation link.

1. Deploy the validated source to the Forge production environment.
2. In Atlassian Developer Console, open the existing Seepsight Forge app and select **Distribution**.
3. Set distribution to **Sharing** so judges outside the developer's organisation can install using the generated link. Select Jira as the product.
4. Copy the generated installation link into the Devpost submission.
5. A Jira site administrator opens the link, selects their Jira site, installs the app and approves the requested scopes.
6. In Jira, open **Apps → Seepsight Intelligence** or the Seepsight project page. Select an accessible Jira project.
7. Open the **Demo** workspace to inspect the synthetic six-finding sample. Use the **Company** workspace to upload the judge's own permitted test files.
8. For Rovo testing, open the **Seepsight Procurement** agent from the Jira Agents/Rovo interface and grant the app access if the site's administration flow requests it.
9. Test summary and finding search first. Ask the agent to create one consolidated investigation only when ready. Verify the resulting Jira issue, status and assignee.
10. Do not upload confidential or personal data into the demo workspace.

## Suggested judge test prompts

- "Using only the synthetic demo workspace, summarise the procurement analysis and list all available finding categories. Do not create an issue."
- "Search the demo findings for delivery variance and show the evidence references. Do not create an issue."
- "Create one consolidated Jira investigation for all documented demo findings."
- "Check the demo investigation status and show its assignee."
- "Search for a Jira user assignable to this project and assign the demo investigation to that user."

## Under-five-minute YouTube demo plan

- **0:00–0:30 — Problem:** Procurement evidence is split across operational files; discrepancies need evidence and accountable action.
- **0:30–1:10 — Product:** Open Seepsight in Jira, select a project, and explain the separate Demo and Company workspaces.
- **1:10–2:00 — Upload and analysis:** In Company mode, upload a small prepared set of CSV, XLSX or JSON procurement files. Show dataset detection, findings, supplier risk, potential exposure and missing-data warnings.
- **2:00–2:45 — Evidence:** Open a finding and show its source files/rows and the verification caveat.
- **2:45–3:35 — Jira action:** Create one consolidated investigation, then show the Jira issue and its assignment/status workflow.
- **3:35–4:30 — Rovo:** Open Seepsight Procurement, request a summary and evidence search, then show the investigation status/assignment actions. Explicitly label synthetic demo records.
- **4:30–4:50 — Impact:** Close with the outcome: evidence-first procurement review connected to Jira accountability.

Record the actual working app on screen. Keep the video under five minutes, upload it to YouTube, set visibility to Public, and paste the URL into Devpost. Do not use copyrighted music or third-party trademarks without permission.

## Final release checklist

- [ ] Run `npm test`.
- [ ] Run `npm run build:ui`.
- [ ] Run `npx forge lint`.
- [ ] Deploy the validated build to the Codegeist Rovo-enabled development site and verify the Rovo launch, six demo findings, CSV/XLSX/JSON uploads, evidence, consolidated issue, status and assignment.
- [ ] Test with a second Jira user/site admin where possible.
- [ ] Review app permissions and ensure the demo/company data separation is clear.
- [ ] Deploy the final validated source to Forge production.
- [ ] Enable app sharing and generate the judge installation link.
- [ ] Record and publish the public YouTube demo video (under five minutes).
- [ ] Complete every required Devpost field, select Apps for Business Teams and Best Agents, and submit before the deadline.
