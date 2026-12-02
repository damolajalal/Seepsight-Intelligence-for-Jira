import pytest
from types import SimpleNamespace

from app.pairing import PairingError, issue_pairing_code, pairing_code_hash


def test_pairing_code_is_hashed_and_never_returned_as_document_key():
    code = "a-secure-random-pairing-code-with-enough-entropy"
    digest = pairing_code_hash(code)
    assert digest != code
    assert len(digest) == 64
    assert digest == pairing_code_hash(code)


def test_pairing_code_hash_rejects_short_or_blank_input():
    for value in ("", "short", " " * 30):
        with pytest.raises(PairingError):
            pairing_code_hash(value)


class FakeSnapshot:
    def __init__(self, value):
        self.exists = value is not None
        self.value = value

    def to_dict(self):
        return self.value


class FakeReference:
    def __init__(self, store, key):
        self.store = store
        self.key = key

    def get(self, transaction=None):
        return FakeSnapshot(self.store.get(self.key))

    def collection(self, name):
        nested = self.store.setdefault(self.key, {}).setdefault("_collections", {})
        return FakeCollection(nested.setdefault(name, {}))

    def set(self, value, merge=False):
        if merge and self.key in self.store:
            self.store[self.key].update(value)
        else:
            self.store[self.key] = value


class FakeCollection:
    def __init__(self, store):
        self.store = store
        self.counter = 0

    def document(self, key=None):
        if key is None:
            self.counter += 1
            key = f"generated-{self.counter}"
        return FakeReference(self.store, key)


class FakeTransaction:
    def update(self, reference, value):
        if reference.key not in reference.store:
            raise AssertionError("Cannot update a missing document")
        reference.store[reference.key].update(value)

    def set(self, reference, value):
        reference.set(value)


class FakeDB:
    def __init__(self, collections):
        self.collections = collections

    def collection(self, name):
        return FakeCollection(self.collections.setdefault(name, {}))

    def transaction(self):
        return FakeTransaction()


class FakeFirebaseAuth:
    def get_user(self, uid):
        assert uid == "firebase-user"
        return SimpleNamespace(
            disabled=False,
            email_verified=True,
            email="owner@example.com",
        )


def test_pairing_redemption_consumes_code_and_creates_audited_link(monkeypatch):
    from datetime import datetime, timedelta, timezone
    import app.pairing as pairing

    monkeypatch.setattr(pairing.firestore, "transactional", lambda fn: fn)
    code = "a-secure-random-pairing-code-with-enough-entropy"
    digest = pairing_code_hash(code)
    db = FakeDB({
        "_jira_pairing_codes": {
            digest: {
                "firebase_uid": "firebase-user",
                "company_id": "company-1",
                "email": "owner@example.com",
                "status": "pending",
                "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
            }
        },
        "_jira_account_links": {},
        "users": {
            "firebase-user": {
                "uid": "firebase-user",
                "email": "owner@example.com",
                "company_id": "company-1",
            }
        },
        "companies": {
            "company-1": {
                "status": "active",
                "name": "Verified Workspace",
                "_collections": {
                    "members": {
                        "firebase-user": {
                            "uid": "firebase-user",
                            "email": "owner@example.com",
                            "status": "active",
                            "role": "admin",
                        }
                    }
                },
            }
        },
    })

    result = pairing.redeem_pairing_code(
        db, FakeFirebaseAuth(), "jira-cloud", "jira-account",
        "jira-installation", code,
    )

    assert result["company_name"] == "Verified Workspace"
    assert db.collections["_jira_pairing_codes"][digest]["status"] == "consumed"
    link_key = pairing.link_document_id("jira-cloud", "jira-account")
    link = db.collections["_jira_account_links"][link_key]
    assert link["firebase_uid"] == "firebase-user"
    assert link["company_id"] == "company-1"
    assert link["status"] == "active"
    audit = db.collections["companies"]["company-1"]["_collections"]["audit_events"]
    assert next(iter(audit.values()))["event_type"] == "jira_account_linked"


def test_pairing_redemption_rejects_reuse_of_consumed_code(monkeypatch):
    from datetime import datetime, timedelta, timezone
    import app.pairing as pairing

    monkeypatch.setattr(pairing.firestore, "transactional", lambda fn: fn)
    code = "a-secure-random-pairing-code-with-enough-entropy"
    digest = pairing_code_hash(code)
    db = FakeDB({
        "_jira_pairing_codes": {
            digest: {
                "firebase_uid": "firebase-user",
                "company_id": "company-1",
                "email": "owner@example.com",
                "status": "consumed",
                "expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
            }
        },
        "_jira_account_links": {},
    })

    with pytest.raises(PairingError):
        pairing.redeem_pairing_code(
            db, FakeFirebaseAuth(), "jira-cloud", "jira-account",
            "jira-installation", code,
        )


def test_revoke_jira_link_revokes_only_current_account_and_audits(monkeypatch):
    import app.pairing as pairing

    monkeypatch.setattr(pairing.firestore, "transactional", lambda fn: fn)
    own_key = pairing.link_document_id("jira-cloud", "jira-account")
    other_key = pairing.link_document_id("jira-cloud", "another-account")
    db = FakeDB({
        "_jira_account_links": {
            own_key: {
                "firebase_uid": "firebase-user",
                "company_id": "company-1",
                "cloud_id": "jira-cloud",
                "account_id": "jira-account",
                "installation_id": "jira-installation",
                "status": "active",
            },
            other_key: {
                "firebase_uid": "another-user",
                "company_id": "company-1",
                "status": "active",
            },
        },
        "users": {
            "firebase-user": {
                "uid": "firebase-user",
                "company_id": "company-1",
            }
        },
        "companies": {
            "company-1": {"status": "active"}
        },
    })

    revoked = pairing.revoke_jira_link(
        db, "jira-cloud", "jira-account", "jira-installation",
        actor_account_id="jira-account",
    )

    assert revoked is True
    assert db.collections["_jira_account_links"][own_key]["status"] == "revoked"
    assert db.collections["_jira_account_links"][own_key]["revoked_by_account_id"] == "jira-account"
    assert db.collections["_jira_account_links"][own_key]["revoked_by_actor_account_id"] == "jira-account"
    assert db.collections["_jira_account_links"][other_key]["status"] == "active"
    audit = db.collections["companies"]["company-1"]["_collections"]["audit_events"]
    event = next(iter(audit.values()))
    assert event["event_type"] == "jira_account_link_revoked"
    assert event["actor_uid"] == "firebase-user"
    assert event["atlassian_actor_account_id"] == "jira-account"


def test_revoke_jira_link_rejects_a_different_installation(monkeypatch):
    import app.pairing as pairing

    monkeypatch.setattr(pairing.firestore, "transactional", lambda fn: fn)
    key = pairing.link_document_id("jira-cloud", "jira-account")
    db = FakeDB({
        "_jira_account_links": {
            key: {
                "firebase_uid": "firebase-user",
                "company_id": "company-1",
                "installation_id": "original-installation",
                "status": "active",
            }
        }
    })

    with pytest.raises(PairingError, match="different app installation"):
        pairing.revoke_jira_link(
            db, "jira-cloud", "jira-account", "another-installation"
        )

    assert db.collections["_jira_account_links"][key]["status"] == "active"


def test_revoke_jira_link_is_idempotent_for_already_revoked_link(monkeypatch):
    import app.pairing as pairing

    monkeypatch.setattr(pairing.firestore, "transactional", lambda fn: fn)
    key = pairing.link_document_id("jira-cloud", "jira-account")
    db = FakeDB({
        "_jira_account_links": {
            key: {"status": "revoked"}
        }
    })

    assert pairing.revoke_jira_link(
        db, "jira-cloud", "jira-account", "jira-installation"
    ) is False



def test_pairing_code_issuance_is_admin_only_hashed_and_expires(monkeypatch):
    from datetime import datetime, timezone
    import app.pairing as pairing

    code = "a-secure-random-pairing-code-with-enough-entropy"
    monkeypatch.setattr(pairing.secrets, "token_urlsafe", lambda size: code)
    db = FakeDB({
        "users": {
            "firebase-user": {
                "uid": "firebase-user",
                "email": "owner@example.com",
                "company_id": "company-1",
            }
        },
        "companies": {
            "company-1": {
                "status": "active",
                "name": "Verified Workspace",
                "_collections": {
                    "members": {
                        "firebase-user": {
                            "uid": "firebase-user",
                            "email": "owner@example.com",
                            "status": "active",
                            "role": "admin",
                        }
                    }
                },
            }
        },
        "_jira_pairing_codes": {},
    })

    result = issue_pairing_code(db, FakeFirebaseAuth(), "firebase-user")

    digest = pairing_code_hash(code)
    saved = db.collections["_jira_pairing_codes"][digest]
    assert result["code"] == code
    assert result["company_name"] == "Verified Workspace"
    assert saved["status"] == "pending"
    assert saved["firebase_uid"] == "firebase-user"
    assert saved["company_id"] == "company-1"
    assert saved["expires_at"] > saved["created_at"]
    assert (saved["expires_at"] - saved["created_at"]).total_seconds() == 600
    assert code not in str(db.collections["_jira_pairing_codes"])
    audit = db.collections["companies"]["company-1"]["_collections"]["audit_events"]
    assert next(iter(audit.values()))["event_type"] == "jira_pairing_code_issued"


def test_pairing_code_issuance_rejects_non_admin_member():
    db = FakeDB({
        "users": {
            "firebase-user": {
                "uid": "firebase-user",
                "email": "owner@example.com",
                "company_id": "company-1",
            }
        },
        "companies": {
            "company-1": {
                "status": "active",
                "_collections": {
                    "members": {
                        "firebase-user": {
                            "uid": "firebase-user",
                            "email": "owner@example.com",
                            "status": "active",
                            "role": "member",
                        }
                    }
                },
            }
        },
    })

    with pytest.raises(PairingError, match="Only a company owner or administrator"):
        issue_pairing_code(db, FakeFirebaseAuth(), "firebase-user")
