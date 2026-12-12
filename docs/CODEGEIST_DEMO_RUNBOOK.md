# Codegeist 2026 demo runbook

## Product story

**Seepsight Intelligence for Jira** helps procurement and finance teams turn fragmented purchasing records into evidence-linked findings and accountable Jira investigations. Users upload procurement datasets, review supplier risk and potential exposure, inspect source references, and create one consolidated investigation in the selected Jira project. A native Rovo agent can summarise the analysis, search findings and support investigation actions.

The app uses uploaded records in the selected Jira project. The built-in demo is synthetic only. Do not describe synthetic suppliers or sample amounts as live company facts, and do not describe potential exposure as a confirmed loss.

## Five-minute demonstration

### 0:00–0:30 — Problem
Explain that procurement evidence is spread across purchase orders, invoices, receipts, supplier records, requisitions, approvals and payment files. A discrepancy needs traceable evidence and an accountable owner.

### 0:30–1:00 — Open Seepsight in Jira
Open **Apps → Seepsight Intelligence**, select the Jira project and explain the separation between Company and Demo workspaces.

### 1:00–2:00 — Upload and analyse
Switch to Company mode and upload a small prepared dataset set. Show multiple CSV, XLSX or JSON files, dataset recognition, analysis, findings, supplier risk, potential exposure and missing-data warnings. Use only synthetic or non-confidential sample files for the recording.

### 2:00–2:40 — Inspect evidence
Open a finding and show its linked source file/row references and the verification steps. Explain that the tool identifies indicators; a human reviewer must verify the source documents and approval trail.

### 2:40–3:25 — Create one Jira investigation
Create one consolidated investigation for the selected analysis. Open the resulting Jira Task and show that it contains the available findings and evidence references. Show its status and assignment controls.

### 3:25–4:35 — Demonstrate Rovo
Open the **Seepsight Procurement** agent on the Codegeist Rovo-enabled site. Ask for a demo summary and finding search first. Then explicitly ask it to create one consolidated demo investigation, retrieve its status and, if time permits, assign it to an eligible Jira user. Clearly state that the demo dataset is synthetic.

### 4:35–4:55 — Impact and close
Close with the value: procurement teams move from fragmented records to evidence-first review and accountable Jira action without treating indicators as proven misconduct or confirmed loss.

## Judge test prompts

1. "Using only the synthetic demo workspace, summarise the procurement analysis and list the available finding categories. Do not create an issue."
2. "Search the demo findings for delivery variance and show the evidence references. Do not create an issue."
3. "Create one consolidated Jira investigation for all documented demo findings."
4. "Check the demo investigation status and show its assignee."
5. "Find a Jira user assignable to this project and assign the demo investigation to that user."

## Live acceptance checklist

- [ ] App opens from Jira Apps navigation and project page.
- [ ] Project selector only offers projects accessible to the signed-in user.
- [ ] Company and Demo workspaces remain isolated.
- [ ] CSV upload works.
- [ ] XLSX upload works.
- [ ] JSON upload works.
- [ ] Multi-file analysis correlates shared procurement references and reports missing fields.
- [ ] Findings show evidence source references and verification caveats.
- [ ] Supplier risk and potential exposure render without presenting estimates as confirmed losses.
- [ ] One consolidated company investigation is created for all saved findings.
- [ ] One consolidated demo investigation is created for all documented demo findings.
- [ ] Investigation status and assignee load from Jira.
- [ ] Assignable-user search and assignment work with the current user's Jira permissions.
- [ ] Rovo agent opens from the app and can call summary and finding-search actions.
- [ ] Rovo can create, retrieve and assign the consolidated investigation only after explicit instruction.
- [ ] A second authorised Jira user can install/access the app and test within their permissions.
- [ ] Narrow-screen layout, keyboard navigation and accessible names are checked.

## Release and submission checklist

- [ ] `npm test` passes.
- [ ] `npm run build:ui` passes.
- [ ] `npx forge lint` passes in the authenticated local environment.
- [ ] Latest source is deployed and verified on the Codegeist Rovo-enabled development site.
- [ ] Final validated source is deployed to Forge production.
- [ ] Sharing is enabled in the Atlassian Developer Console and the installation link is copied.
- [ ] Installation instructions and judge test prompts are included in Devpost.
- [ ] A demonstration video under five minutes is uploaded to YouTube and set to Public.
- [ ] Devpost category **Apps for Business Teams** and bonus **Best Agents — Rovo/Assignable agents** are selected.
- [ ] The technology explanation and honest feature description are completed.
- [ ] Submission is completed before December 22, 2026, 12:00 p.m. Pacific Time.

## Claims to avoid

Do not claim a production Seepsight API connection, Gemini or NVIDIA NIM integration, Teamwork Graph, Atlassian MCP, Marketplace publication, confirmed financial loss, or verified savings/recovery. These are not part of the verified current Forge implementation.

Do not claim a test is complete until it has been performed in the installed Jira app. The local test suite and simulated browser tests do not replace live Jira validation.
