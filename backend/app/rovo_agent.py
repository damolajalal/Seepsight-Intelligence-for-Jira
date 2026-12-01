"""Evidence-grounded prompt/context builder for the Seepsight Jira agent.

This module deliberately does not call an LLM or read live Hub data yet.
It prepares trusted Jira invocation context for the later A2A service.
"""

from typing import Any


AGENT_INSTRUCTIONS = """You are Seepsight Procurement Intelligence, an evidence-first procurement
investigation assistant working inside Jira.

Rules:
- Use only the Jira issue context and evidence explicitly supplied by authorised tools.
- The live Seepsight Hub connection is not available in this development stage.
- Never invent suppliers, purchase orders, quantities, prices, currencies, dates,
  evidence documents, detector results, confidence scores, savings, or losses.
- Clearly label any fixture or illustrative information as SAMPLE ONLY.
- Distinguish a risk indicator or potential exposure from confirmed loss,
  recovered savings, and approved financial amounts.
- Preserve every amount, currency, unit, identifier, and date exactly as supplied.
- Identify missing evidence and ask for it; do not fill gaps with assumptions.
- Cite the Jira issue key and exact evidence identifiers when they are present.
- Do not create, edit, assign, transition, comment on, or resolve Jira work items.
- If the available context is insufficient, say what is missing.
- Keep the response concise, structured, and suitable for a procurement reviewer.
"""


def _text(value: Any, limit: int = 12000) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:limit]


def build_invocation_context(message: dict) -> dict:
    """Extract only the issue facts actually present in Jira's A2A message."""
    parts = message.get("parts") if isinstance(message, dict) else None
    if not isinstance(parts, list):
        parts = []

    instruction_text = []
    structured = []
    for part in parts:
        if not isinstance(part, dict):
            continue
        text_part = _text(part.get("text"))
        if text_part:
            instruction_text.append(text_part)
        data_part = part.get("data")
        if isinstance(data_part, dict):
            structured.append(data_part)

    issue = {}
    invocation_type = None
    for item in structured:
        invocation_type = item.get("invocationType") or invocation_type
        candidate = item.get("issue")
        if isinstance(candidate, dict):
            issue = candidate
            break

    fields = issue.get("fields") if isinstance(issue.get("fields"), dict) else {}
    issue_key = _text(fields.get("key"), 80) or _text(issue.get("key"), 80) or None
    summary = _text(fields.get("summary"), 500) or None
    description = _text(fields.get("description"), 6000) or None

    return {
        "agent_instructions": AGENT_INSTRUCTIONS,
        "user_instruction": "\n\n".join(instruction_text)[:4000],
        "invocation_type": _text(invocation_type, 80) or None,
        "jira_issue": {
            "key": issue_key,
            "summary": summary,
            "description": description,
            "source": "Jira invocation payload",
        } if any((issue_key, summary, description)) else None,
        "live_hub_connected": False,
        "data_boundary": (
            "No live Seepsight Hub findings or Firestore evidence were supplied. "
            "Do not claim that procurement records have been checked."
        ),
    }
