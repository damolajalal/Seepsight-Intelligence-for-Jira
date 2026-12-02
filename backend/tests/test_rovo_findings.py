from app.rovo_agent import build_verified_findings_message


def test_verified_response_uses_only_supplied_company_findings_and_labels_exposure():
    message = {
        "parts": [
            {"text": "Review this procurement issue."},
            {"data": {"issue": {"key": "PROC-42", "fields": {"summary": "Delivery variance"}}}},
        ]
    }
    membership = {"company_name": "Example Workspace"}
    findings = {
        "analysis_id": "analysis-123",
        "returned_count": 1,
        "has_more": False,
        "findings": [{
            "finding_id": "F-100",
            "finding_type": "Short delivery",
            "entity": "Supplier A",
            "severity": "High",
            "affected_orders": 2,
            "leakage": 1250,
            "evidence": "PO-1; GRN-1",
        }],
    }

    result = build_verified_findings_message(message, membership, findings)

    assert "Example Workspace" in result
    assert "PROC-42" in result
    assert "analysis-123" in result
    assert "F-100" in result
    assert "PO-1; GRN-1" in result
    assert "not, by itself, confirmed loss" in result
    assert "No currency or unit is inferred" in result


def test_verified_response_does_not_invent_findings_when_analysis_is_missing():
    result = build_verified_findings_message(
        {"parts": []},
        {"company_name": "Example Workspace"},
        {"analysis_id": None, "findings": [], "returned_count": 0},
    )

    assert "No completed analysis is currently available" in result
    assert "Short delivery" not in result
