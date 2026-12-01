from app.rovo_agent import AGENT_INSTRUCTIONS, build_invocation_context


def test_extracts_only_jira_issue_context():
    result = build_invocation_context({
        "parts": [
            {"text": "Review this procurement case."},
            {"data": {
                "invocationType": "ISSUE_ASSIGNMENT",
                "issue": {"id": "123", "fields": {
                    "key": "PROC-12",
                    "summary": "Check short delivery",
                    "description": "PO quantity: 50. Received quantity: 42."
                }}
            }}
        ]
    })

    assert result["invocation_type"] == "ISSUE_ASSIGNMENT"
    assert result["jira_issue"]["key"] == "PROC-12"
    assert result["jira_issue"]["summary"] == "Check short delivery"
    assert "50" in result["jira_issue"]["description"]
    assert result["live_hub_connected"] is False
    assert "No live Seepsight Hub findings" in result["data_boundary"]


def test_does_not_invent_missing_issue_fields():
    result = build_invocation_context({"parts": [{"text": "Investigate this."}]})

    assert result["jira_issue"] is None
    assert result["live_hub_connected"] is False
    assert "Never invent suppliers" in AGENT_INSTRUCTIONS


def test_ignores_non_dict_parts_and_non_text_values():
    result = build_invocation_context({
        "parts": [None, "not a part", {"text": 42}, {"data": "not structured"}]
    })

    assert result["user_instruction"] == ""
    assert result["jira_issue"] is None
