from datetime import datetime, timezone
from types import SimpleNamespace

from app.workspace import list_latest_findings


class Snapshot:
    def __init__(self, value=None, doc_id="doc"):
        self.value = value
        self.id = doc_id
        self.exists = value is not None

    def to_dict(self):
        return self.value


class Query:
    def __init__(self, items):
        self.items = items

    def order_by(self, field):
        assert field == "_finding_number"
        return self

    def limit(self, count):
        self.items = self.items[:count]
        return self

    def stream(self):
        return iter(self.items)


class Collection:
    def __init__(self, docs=None):
        self.docs = docs or {}

    def document(self, key=None):
        if key is None:
            key = f"audit-{len(self.docs)}"
        return self.docs.setdefault(key, Document())

    def get(self, key):
        return self.docs[key]

    def order_by(self, field):
        return Query(list(self.docs.values()))


class Document:
    def __init__(self, value=None, children=None, doc_id="doc"):
        self.value = value
        self.children = children or {}
        self.id = doc_id
        self.writes = []

    @property
    def exists(self):
        return self.value is not None

    def to_dict(self):
        return self.value

    def get(self):
        return Snapshot(self.value, self.id)

    def collection(self, name):
        return self.children.setdefault(name, Collection())

    def set(self, value):
        self.writes.append(value)


class CompanyCollection:
    def __init__(self, company):
        self.company = company

    def document(self, key):
        assert key == "company-1"
        return self.company


def test_latest_findings_are_allowlisted_bounded_and_audited():
    finding = Document({
        "finding_id": "F-1",
        "finding_type": "Short delivery",
        "entity": "Supplier A",
        "severity": "High",
        "affected_orders": 2,
        "leakage": 1250.5,
        "evidence": "PO-1 and PO-2",
        "raw_invoice_text": "must not be returned",
        "_finding_number": 0,
    }, doc_id="finding_000000000000")
    analysis = Document(
        {"analysis_id": "analysis-1", "finding_count": 1,
         "results_status": "complete",
         "updated_at": datetime(2026, 12, 1, tzinfo=timezone.utc)},
        {"findings": Collection({"finding-1": finding})},
        doc_id="analysis-1",
    )
    audits = Collection()
    company = Document(
        {"latest_analysis_id": "analysis-1"},
        {"analyses": Collection({"analysis-1": analysis}), "audit_events": audits},
        doc_id="company-1",
    )
    db = SimpleNamespace(collection=lambda name: CompanyCollection(company))
    identity = SimpleNamespace(
        cloud_id="jira-site", account_id="jira-user",
        actor_account_id=None, installation_id="jira-install",
    )

    result = list_latest_findings(
        db, {"company_id": "company-1"}, identity, limit=10
    )

    assert result["analysis_id"] == "analysis-1"
    assert result["returned_count"] == 1
    assert result["findings"][0]["finding_id"] == "F-1"
    assert result["findings"][0]["leakage"] == 1250.5
    assert "raw_invoice_text" not in result["findings"][0]
    assert "_finding_number" not in result["findings"][0]
    assert len(audits.docs) == 1
    assert next(iter(audits.docs.values())).writes[0]["event_type"] == "jira.findings_list_read"


def test_findings_limit_is_validated():
    import pytest
    with pytest.raises(ValueError):
        list_latest_findings(None, {"company_id": "company-1"}, None, limit=0)
