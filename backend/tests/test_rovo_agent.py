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
    assert result["seepsight_findings_in_jira_payload"] is False
    assert "may retrieve company findings separately" in result["data_boundary"]


def test_does_not_invent_missing_issue_fields():
    result = build_invocation_context({"parts": [{"text": "Investigate this."}]})

    assert result["jira_issue"] is None
    assert result["seepsight_findings_in_jira_payload"] is False
    assert "Never invent suppliers" in AGENT_INSTRUCTIONS


def test_ignores_non_dict_parts_and_non_text_values():
    result = build_invocation_context({
        "parts": [None, "not a part", {"text": 42}, {"data": "not structured"}]
    })

    assert result["user_instruction"] == ""
    assert result["jira_issue"] is None


def test_completed_task_has_jira_a2a_shape_and_reuses_context():
    from app.rovo_agent import make_completed_task

    task = make_completed_task({
        "parts": [
            {"text": "Please assess this case."},
            {"data": {"invocationType": "ISSUE_ASSIGNMENT", "issue": {
                "fields": {"key": "PROC-7", "summary": "Possible short delivery"}
            }}}
        ]
    }, "existing-context-123")

    assert task["id"]
    assert task["contextId"] == "existing-context-123"
    assert task["status"]["state"] == "TASK_STATE_COMPLETED"
    message = task["status"]["message"]
    assert message["role"] == "ROLE_AGENT"
    assert message["taskId"] == task["id"]
    assert message["contextId"] == task["contextId"]
    assert "PROC-7" in message["parts"][0]["text"]
    assert "No company findings were supplied" in message["parts"][0]["text"]


def test_task_document_scope_isolated_by_tenant_user_and_installation():
    from app.rovo_agent import scoped_task_document_id

    base = scoped_task_document_id("site-a", "user-a", "install-a", "task-1")
    assert base != scoped_task_document_id("site-b", "user-a", "install-a", "task-1")
    assert base != scoped_task_document_id("site-a", "user-b", "install-a", "task-1")
    assert base != scoped_task_document_id("site-a", "user-a", "install-b", "task-1")


def test_new_assignment_creates_independent_context_and_task():
    from app.rovo_agent import make_completed_task

    message = {"parts": [{"text": "Review the procurement issue."}]}
    first = make_completed_task(message)
    second = make_completed_task(message)

    assert first["id"] != second["id"]
    assert first["contextId"] != second["contextId"]


def test_retry_in_same_context_uses_a_new_task_id():
    from app.rovo_agent import make_completed_task

    message = {"parts": [{"text": "Please retry the review."}]}
    first = make_completed_task(message, "jira-chat-context-42")
    retry = make_completed_task(message, "jira-chat-context-42")

    assert first["contextId"] == retry["contextId"]
    assert first["id"] != retry["id"]


def test_verified_findings_response_discloses_snapshot_scope_and_request():
    from app.rovo_agent import build_verified_findings_message

    response = build_verified_findings_message(
        {"parts": [{"text": "Check whether the supplier has repeated short deliveries."}]},
        {"company_name": "Example Workspace"},
        {
            "analysis_id": "analysis-2026-12",
            "returned_count": 1,
            "findings": [{
                "finding_id": "F-100",
                "finding_type": "Short delivery",
                "entity": "Example Supplier",
                "severity": "High",
                "affected_orders": 2,
            }],
        },
    )

    assert "not semantic matching against the Jira request" in response
    assert "Check whether the supplier has repeated short deliveries." in response
    assert "F-100" in response
    assert "not, by itself, confirmed loss" in response


def test_keyword_selection_matches_supplier_and_po_and_excludes_unrelated_findings():
    from app.rovo_agent import select_relevant_findings

    message = {"parts": [{"text": "Investigate Cedarline PO-1005 overcharge"}]}
    findings = [
        {"finding_id": "F-1", "finding_type": "Price increase", "entity": "Cedarline", "po_ids": ["PO-1005"]},
        {"finding_id": "F-2", "finding_type": "Late delivery", "entity": "Northstar", "po_ids": ["PO-2001"]},
    ]

    result = select_relevant_findings(message, findings)

    assert result["matched_count"] == 1
    assert result["findings"][0]["finding_id"] == "F-1"
    assert "cedarline" in result["matched_terms"]
    assert "po-1005" in result["matched_terms"]


def test_keyword_selection_does_not_return_unmatched_findings():
    from app.rovo_agent import select_relevant_findings

    result = select_relevant_findings(
        {"parts": [{"text": "Check Cedarline supplier"}]},
        [{"finding_id": "F-2", "finding_type": "Late delivery", "entity": "Northstar"}],
    )

    assert result["findings"] == []
    assert result["matched_count"] == 0
    assert result["source_count"] == 1


def test_verified_response_discloses_no_keyword_match():
    from app.rovo_agent import build_verified_findings_message

    response = build_verified_findings_message(
        {"parts": [{"text": "Investigate Cedarline PO-1005"}]},
        {"company_name": "Example Workspace"},
        {
            "analysis_id": "analysis-2026-12",
            "returned_count": 1,
            "findings": [{
                "finding_id": "F-2",
                "finding_type": "Late delivery",
                "entity": "Northstar",
            }],
        },
    )

    assert "No exact keyword match was found" in response
    assert "does not establish that the issue is clear" in response
