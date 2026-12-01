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

    def set(self, value):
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
        self.store = {}

    def collection(self, name):
        assert name == "_rovo_agent_tasks"
        return Collection(self.store)


def identity(account_id="user-1", cloud_id="site-1", installation_id="install-1"):
    return SimpleNamespace(
        cloud_id=cloud_id,
        account_id=account_id,
        installation_id=installation_id,
    )


def test_send_message_returns_working_task_then_get_task_returns_result(monkeypatch):
    db = FakeFirestore()
    monkeypatch.setattr(main, "_firestore_client", lambda: db)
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
    assert task["status"]["state"] == "TASK_STATE_WORKING"

    polled = main.rovo_a2a_json_rpc({
        "jsonrpc": "2.0",
        "id": "request-2",
        "method": "GetTask",
        "params": {"id": task["id"]},
    }, identity())

    assert polled["result"]["status"]["state"] == "TASK_STATE_COMPLETED"
    assert "PROC-9" in polled["result"]["status"]["message"]["parts"][0]["text"]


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
