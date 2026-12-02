from types import SimpleNamespace

import app.main as main


class Snapshot:
    def __init__(self, value):
        self.exists = value is not None
        self._value = value

    def to_dict(self):
        return self._value


class Document:
    def __init__(self, store, key):
        self.store = store
        self.key = key

    def set(self, value, merge=False):
        if merge and self.key in self.store:
            self.store[self.key].update(value)
        else:
            self.store[self.key] = value

    def get(self):
        return Snapshot(self.store.get(self.key))


class Collection:
    def __init__(self, store):
        self.store = store

    def document(self, key):
        return Document(self.store, key)


class FakeFirestore:
    def __init__(self):
        self.collections = {}

    def collection(self, name):
        return Collection(self.collections.setdefault(name, {}))


def identity(account_id="user-1", cloud_id="site-1", installation_id="install-1"):
    return SimpleNamespace(
        app_id="ari:cloud:ecosystem::app/app-1",
        cloud_id=cloud_id,
        account_id=account_id,
        installation_id=f"ari:cloud:ecosystem::installation/{installation_id}",
        environment_id="environment-1",
    )


def test_send_message_returns_working_task_then_get_task_returns_result(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    # An unlinked Jira identity must never trigger company findings retrieval.
    def unexpected_findings_read(*args, **kwargs):
        raise AssertionError("findings must not be read for an unlinked Jira identity")
    monkeypatch.setattr(main, "list_latest_findings", unexpected_findings_read)
    payload = {
        "jsonrpc": "2.0",
        "id": "request-1",
        "method": "SendMessage",
        "params": {"message": {"role": "ROLE_USER", "parts": [
            {"text": "Review this procurement issue."},
            {"data": {"invocationType": "ISSUE_ASSIGNMENT", "issue": {
                "fields": {"key": "PROC-9", "summary": "Check delivery"}
            }}}
        ]}},
    }

    accepted = main.rovo_a2a_json_rpc(payload, identity())
    task = accepted["result"]["task"]
    assert task["status"]["state"] == "TASK_STATE_COMPLETED"

    polled = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-2",
        "method": "GetTask",
        "params": {"id": task["id"]},
    }, identity())

    assert polled["result"]["status"]["state"] == "TASK_STATE_COMPLETED"
    assert polled["result"]["id"] == task["id"]
    assert polled["result"]["status"]["message"]["parts"][0]["text"] == task["status"]["message"]["parts"][0]["text"]
    assert "PROC-9" in polled["result"]["status"]["message"]["parts"][0]["text"]


def test_linked_send_message_uses_only_verified_membership_findings(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    verified_membership = {
        "company_id": "company-verified",
        "company_name": "Verified Workspace",
        "role": "admin",
        "firebase_uid": "firebase-user",
    }
    seen = {}

    def resolve_membership(db_arg, auth_arg, cloud_id, account_id):
        seen["identity"] = (cloud_id, account_id)
        return verified_membership

    def read_findings(db_arg, membership, identity_arg, limit):
        seen["membership"] = membership
        seen["limit"] = limit
        return {
            "analysis_id": "analysis-verified",
            "returned_count": 1,
            "has_more": False,
            "findings": [{
                "finding_id": "F-verified",
                "finding_type": "Short delivery",
                "entity": "Supplier A",
            }],
        }

    monkeypatch.setattr(main, "resolve_active_membership", resolve_membership)
    monkeypatch.setattr(main, "list_latest_findings", read_findings)
    result = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-linked",
        "method": "SendMessage",
        "params": {"message": {"parts": [{"text": "Review Supplier A."}]}},
    }, identity())

    task_id = result["result"]["task"]["id"]
    saved = next(iter(db.collections["_rovo_agent_tasks"].values()))["task"]
    reply = saved["status"]["message"]["parts"][0]["text"]
    assert seen["identity"] == ("site-1", "user-1")
    assert seen["membership"] is verified_membership
    assert seen["limit"] == 50
    assert "Verified Workspace" in reply
    assert "analysis-verified" in reply
    assert "F-verified" in reply
    assert task_id == saved["id"]


def test_task_lookup_is_private_to_invoking_user(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    accepted = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-1",
        "method": "SendMessage",
        "params": {"message": {"parts": [{"text": "Check this."}]}},
    }, identity())
    task_id = accepted["result"]["task"]["id"]

    denied = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-2",
        "method": "GetTask",
        "params": {"id": task_id},
    }, identity(account_id="different-user"))

    assert denied["error"]["code"] == -32001
    assert denied["error"]["data"][0]["reason"] == "TASK_NOT_FOUND"


def test_task_lookup_is_private_to_invoking_site_and_installation(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    accepted = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-1",
        "method": "SendMessage",
        "params": {"message": {"parts": [{"text": "Check this."}]}},
    }, identity())
    task_id = accepted["result"]["task"]["id"]

    for other_identity in (
        identity(cloud_id="different-site"),
        identity(installation_id="different-installation"),
    ):
        denied = main.rovo_a2a_json_rpc({
            "jsonrpc": "2.0",
            "id": "request-cross-boundary",
            "method": "GetTask",
            "params": {"id": task_id},
        }, other_identity)
        assert denied["error"]["code"] == -32001
        assert denied["error"]["data"][0]["reason"] == "TASK_NOT_FOUND"


def test_completed_task_cannot_be_canceled(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    accepted = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-1",
        "method": "SendMessage",
        "params": {"message": {"parts": [{"text": "Check this."}]}},
    }, identity())
    task_id = accepted["result"]["task"]["id"]

    canceled = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-2",
        "method": "CancelTask",
        "params": {"id": task_id},
    }, identity())

    assert canceled["error"]["code"] == -32002
    assert canceled["error"]["data"][0]["reason"] == "TASK_NOT_CANCELABLE"


def test_unknown_method_returns_json_rpc_error():
    result = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-1",
        "method": "NotARealMethod",
        "params": {},
    }, identity())

    assert result["error"]["code"] == -32601


def test_rovo_identity_uses_user_token_not_ui_only_principal(monkeypatch):
    base = SimpleNamespace(
        app_id="trusted-app",
        cloud_id="site-1",
        account_id=None,
        installation_id="install-1",
        environment_id="dev",
        actor_account_id=None,
        api_base_url="https://api.atlassian.com/ex/jira/site-1",
    )
    monkeypatch.setattr(main, "validate_forge_token", lambda *args, **kwargs: base)

    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {"accountId": "verified-user-9"}

    def fake_get(url, headers, timeout):
        assert url == "https://api.atlassian.com/ex/jira/site-1/rest/api/3/myself"
        assert headers["Authorization"] == "Bearer user-oauth-token"
        assert timeout == 5.0
        return Response()

    monkeypatch.setattr(main.httpx, "get", fake_get)
    resolved = main._rovo_identity("Bearer signed-fit", "user-oauth-token")

    assert resolved.account_id == "verified-user-9"
    assert resolved.cloud_id == "site-1"


def test_rovo_identity_rejects_untrusted_api_base_url(monkeypatch):
    base = SimpleNamespace(
        app_id="trusted-app",
        cloud_id="site-1",
        account_id=None,
        installation_id="install-1",
        environment_id="dev",
        actor_account_id=None,
        api_base_url="https://attacker.example/ex/jira/site-1",
    )
    monkeypatch.setattr(main, "validate_forge_token", lambda *args, **kwargs: base)

    from fastapi import HTTPException
    import pytest

    with pytest.raises(HTTPException) as exc:
        main._rovo_identity("Bearer signed-fit", "user-oauth-token")
    assert exc.value.status_code == 401


def test_installation_event_records_verified_site_without_company_link(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    event_identity = identity(account_id=None)
    result = main.rovo_installation_event({
        "id": "install-1",
        "app": {"id": "app-1", "version": "1.0.0"},
        "environment": {"id": "environment-1"},
    }, event_identity)

    assert result["installation_recorded"] is True
    assert result["company_linked"] is False
    records = db.collections["_rovo_installations"]
    saved = next(iter(records.values()))
    assert saved["cloud_id"] == "site-1"
    assert saved["installation_id"] == event_identity.installation_id
    assert saved["last_lifecycle_event"] == "avi:forge:installed:app"


def test_upgrade_event_updates_existing_installation_record(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
    event_identity = identity(account_id=None)
    main.rovo_installation_event({
        "id": "install-1",
        "app": {"id": "app-1", "version": "1.0.0"},
        "environment": {"id": "environment-1"},
    }, event_identity)

    main.rovo_upgrade_event({
        "id": "install-1",
        "app": {"id": "app-1", "version": "1.1.0"},
        "environment": {"id": "environment-1"},
    }, event_identity)

    records = db.collections["_rovo_installations"]
    saved = next(iter(records.values()))
    assert saved["last_lifecycle_event"] == "avi:forge:upgraded:app"
    assert saved["app_version"] == "1.1.0"



def test_pairing_code_endpoint_uses_only_verified_firebase_uid(monkeypatch):
    from fastapi import HTTPException
    import pytest

    seen = {}
    monkeypatch.setattr(
        main.firebase_auth,
        "verify_id_token",
        lambda token, app: {"uid": "verified-firebase-user"} if token == "valid-id-token" else (_ for _ in ()).throw(ValueError("invalid")),
    )
    monkeypatch.setattr(main, "_firebase_app", lambda: "firebase-app")
    monkeypatch.setattr(
        main,
        "issue_pairing_code",
        lambda db, auth, uid: seen.update({"uid": uid}) or {
            "code": "one-time-code",
            "expires_at": "2030-01-01T00:10:00+00:00",
            "company_name": "Verified Workspace",
        },
    )
    monkeypatch.setattr(main, "_firestore_client", lambda: FakeFirestore())

    uid = main._firebase_user_uid("Bearer valid-id-token")
    result = main.create_jira_pairing_code(uid)

    assert seen["uid"] == "verified-firebase-user"
    assert result["company_name"] == "Verified Workspace"

    with pytest.raises(HTTPException) as exc:
        main._firebase_user_uid("Bearer invalid-id-token")
    assert exc.value.status_code == 401


def test_pairing_code_endpoint_rejects_missing_bearer_token():
    from fastapi import HTTPException
    import pytest

    with pytest.raises(HTTPException) as exc:
        main._firebase_user_uid(None)
    assert exc.value.status_code == 401
