"""Seepsight API entry point for the Jira Forge integration."""

import os
import uuid
from urllib.parse import urlparse
from functools import lru_cache

import firebase_admin
import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from firebase_admin import auth as firebase_auth
from firebase_admin import firestore

from .forge_auth import FitValidationError, ForgeIdentity, validate_forge_token
from .tenant import TenantAccessError, resolve_active_membership
from .pairing import PairingError, issue_pairing_code, redeem_pairing_code, revoke_jira_link
from .workspace import WorkspaceDataError, get_overview, list_analyses, list_latest_findings


app = FastAPI(
    title="Seepsight Jira Integration API",
    version="0.1.0",
    docs_url=None,
    redoc_url=None,
)

# requestRemote calls the API directly from Jira Cloud's browser context.
# CORS only controls browser access; FIT validation remains mandatory.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https://([a-zA-Z0-9-]+\.atlassian\.net|[a-zA-Z0-9-]+\.apps\.atlassian\.net)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@lru_cache(maxsize=1)
def _firebase_app():
    try:
        return firebase_admin.get_app()
    except ValueError:
        # AWS Lambda can read a Firebase service-account JSON secret through
        # its execution role. Local development and Cloud Run continue to use
        # Application Default Credentials. Never place credentials in source.
        from .firebase_credentials import firebase_credential

        credential = firebase_credential()
        if credential is None:
            return firebase_admin.initialize_app()
        return firebase_admin.initialize_app(credential)


def _firestore_client():
    return firestore.client(app=_firebase_app())


def _firebase_auth_client():
    return firebase_auth


def _identity(authorization: str | None = Header(default=None)) -> ForgeIdentity:
    expected_app_id = os.getenv("FORGE_APP_ID", "").strip()
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Forge identity is required.")
    token = authorization[7:].strip()
    try:
        return validate_forge_token(token, expected_app_id)
    except FitValidationError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc


@app.get("/healthz")
def healthz():
    """Non-sensitive container liveness check; does not expose dependency state."""
    return {"status": "ok", "service": "seepsight-jira-api", "version": "0.1.0"}


@app.get("/api/v1/jira/context")
def jira_context(
    identity: ForgeIdentity = Depends(_identity),
):
    """Return the linked company's safe display context for the signed-in Jira user."""
    try:
        membership = resolve_active_membership(
            _firestore_client(),
            _firebase_auth_client(),
            identity.cloud_id,
            identity.account_id,
        )
    except TenantAccessError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except Exception as exc:
        # Fail closed without leaking Firestore or Firebase internals.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Seepsight identity verification is temporarily unavailable.",
        ) from exc

    return {
        "linked": True,
        "company_name": membership["company_name"],
        "role": membership["role"],
        "jira_site": identity.cloud_id,
    }


def _firebase_user_uid(authorization: str | None = Header(default=None)) -> str:
    """Verify a Seepsight Firebase ID token and return its trusted UID."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="A signed-in Seepsight account is required.")
    token = authorization[7:].strip()
    try:
        claims = firebase_auth.verify_id_token(token, app=_firebase_app())
        uid = claims.get("uid") if isinstance(claims, dict) else None
        if not isinstance(uid, str) or not uid.strip():
            raise ValueError("Firebase token has no UID.")
        return uid
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The Seepsight sign-in could not be verified.") from exc


@app.post("/api/v1/jira/pairing-code")
def create_jira_pairing_code(firebase_uid: str = Depends(_firebase_user_uid)):
    """Issue a one-time Jira pairing code to a verified company owner/admin."""
    try:
        return issue_pairing_code(
            _firestore_client(),
            _firebase_auth_client(),
            firebase_uid,
        )
    except PairingError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A Jira pairing code could not be created. Please retry.",
        ) from exc


class PairingRequest(BaseModel):
    code: str = Field(min_length=24, max_length=160)


@app.post("/api/v1/jira/link")
def create_jira_link(
    payload: PairingRequest,
    identity: ForgeIdentity = Depends(_identity),
):
    """Redeem a Seepsight-issued one-time pairing code for this Jira identity."""
    try:
        membership = redeem_pairing_code(
            _firestore_client(),
            _firebase_auth_client(),
            identity.cloud_id,
            identity.account_id,
            identity.installation_id,
            payload.code,
            actor_account_id=identity.actor_account_id,
        )
    except PairingError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Account linking is temporarily unavailable.",
        ) from exc

    return {
        "linked": True,
        "company_name": membership["company_name"],
        "role": membership["role"],
    }


@app.delete("/api/v1/jira/link")
def delete_jira_link(
    identity: ForgeIdentity = Depends(_identity),
):
    """Disconnect the current Atlassian user from the linked Seepsight account."""
    try:
        revoked = revoke_jira_link(
            _firestore_client(),
            identity.cloud_id,
            identity.account_id,
            identity.installation_id,
            actor_account_id=identity.actor_account_id,
        )
    except PairingError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Account disconnection is temporarily unavailable.",
        ) from exc

    return {"linked": False, "revoked": revoked}


def _verified_membership(identity: ForgeIdentity) -> dict:
    try:
        return resolve_active_membership(
            _firestore_client(),
            _firebase_auth_client(),
            identity.cloud_id,
            identity.account_id,
        )
    except TenantAccessError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Seepsight identity verification is temporarily unavailable.",
        ) from exc


@app.get("/api/v1/jira/overview")
def jira_overview(identity: ForgeIdentity = Depends(_identity)):
    """Return the linked company's latest completed analysis summary."""
    membership = _verified_membership(identity)
    try:
        return get_overview(_firestore_client(), membership, identity)
    except WorkspaceDataError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The Seepsight overview is temporarily unavailable.",
        ) from exc


@app.get("/api/v1/jira/findings")
def jira_findings(
    limit: int = 25,
    identity: ForgeIdentity = Depends(_identity),
):
    """Return a bounded, allowlisted findings view for the verified company."""
    membership = _verified_membership(identity)
    try:
        result = list_latest_findings(_firestore_client(), membership, identity, limit)
        return {
            "company_name": membership["company_name"],
            **result,
        }
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except WorkspaceDataError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The Seepsight findings are temporarily unavailable.",
        ) from exc


@app.get("/api/v1/jira/analyses")
def jira_analyses(
    limit: int = 20,
    identity: ForgeIdentity = Depends(_identity),
):
    """Return a bounded list of completed analysis summaries for this company."""
    membership = _verified_membership(identity)
    try:
        return list_analyses(_firestore_client(), membership, identity, limit)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The Seepsight analysis list is temporarily unavailable.",
        ) from exc



def _rovo_lifecycle_identity(
    authorization: str | None = Header(default=None),
) -> ForgeIdentity:
    """Validate Atlassian lifecycle FITs, which have no end-user principal."""
    expected_app_id = os.getenv("FORGE_APP_ID", "").strip()
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Forge identity is required.")
    try:
        return validate_forge_token(
            authorization[7:].strip(),
            expected_app_id,
            require_principal=False,
        )
    except FitValidationError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc



def _same_forge_identifier(payload_id: str, signed_id: str) -> bool:
    """Accept either the full Forge ARI or its UUID form from lifecycle payloads."""
    def normalise(value: str) -> str:
        return value.rsplit("/", 1)[-1].strip("{}").lower()
    return normalise(payload_id) == normalise(signed_id)


def _record_rovo_installation_event(payload: dict, identity: ForgeIdentity, event_type: str):
    """Record verified app installation/upgrade without linking a company."""
    event = payload.get("event") if isinstance(payload.get("event"), dict) else payload
    app_payload = event.get("app") if isinstance(event.get("app"), dict) else {}
    environment = event.get("environment") if isinstance(event.get("environment"), dict) else {}

    installation_id = event.get("id")
    event_app_id = app_payload.get("id")
    environment_id = environment.get("id")
    if not isinstance(installation_id, str) or not installation_id.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Installation ID is missing.")
    if not _same_forge_identifier(installation_id, identity.installation_id):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Installation identity does not match the signed request.")
    if not isinstance(event_app_id, str) or not _same_forge_identifier(event_app_id, identity.app_id):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="App identity does not match the signed request.")
    if identity.environment_id and environment_id and environment_id != identity.environment_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="App environment does not match the signed request.")

    from hashlib import sha256

    installation_key = sha256(identity.cloud_id.encode("utf-8")).hexdigest()
    try:
        _firestore_client().collection("_rovo_installations").document(installation_key).set({
            "cloud_id": identity.cloud_id,
            "installation_id": identity.installation_id,
            "app_id": identity.app_id,
            "environment_id": environment_id or identity.environment_id,
            "app_version": app_payload.get("version"),
            "status": "installed",
            "last_lifecycle_event": event_type,
            "last_lifecycle_event_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        }, merge=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The Jira installation record could not be saved.",
        ) from exc

    return {
        "accepted": True,
        "installation_recorded": True,
        "company_linked": False,
    }


@app.post("/atlassian/installed")
def rovo_installation_event(
    payload: dict,
    identity: ForgeIdentity = Depends(_rovo_lifecycle_identity),
):
    return _record_rovo_installation_event(payload, identity, "avi:forge:installed:app")


@app.post("/atlassian/upgraded")
def rovo_upgrade_event(
    payload: dict,
    identity: ForgeIdentity = Depends(_rovo_lifecycle_identity),
):
    return _record_rovo_installation_event(payload, identity, "avi:forge:upgraded:app")

def _rovo_identity(
    authorization: str | None = Header(default=None),
    x_forge_oauth_user: str | None = Header(default=None),
) -> ForgeIdentity:
    """Verify the Rovo FIT, then resolve the actual invoking user with appUserToken."""
    expected_app_id = os.getenv("FORGE_APP_ID", "").strip()
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Forge identity is required.")
    if not x_forge_oauth_user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The Jira user token is required.")

    try:
        identity = validate_forge_token(
            authorization[7:].strip(),
            expected_app_id,
            require_principal=False,
        )
    except FitValidationError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    api_base_url = identity.api_base_url
    parsed = urlparse(api_base_url or "")
    expected_path = f"/ex/jira/{identity.cloud_id}"
    if (
        parsed.scheme != "https"
        or parsed.hostname != "api.atlassian.com"
        or parsed.port not in (None, 443)
        or parsed.query
        or parsed.fragment
        or parsed.path.rstrip("/") != expected_path
    ):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed Jira API context is invalid.")

    try:
        response = httpx.get(
            f"{api_base_url.rstrip('/')}/rest/api/3/myself",
            headers={"Authorization": f"Bearer {x_forge_oauth_user}", "Accept": "application/json"},
            timeout=5.0,
        )
        if response.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="The Jira user identity could not be verified.",
            )
        user_payload = response.json()
        account_id = user_payload.get("accountId") if isinstance(user_payload, dict) else None
        if not isinstance(account_id, str) or not account_id.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="The Jira user identity could not be verified.",
            )
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Jira user verification is temporarily unavailable.",
        ) from exc

    return ForgeIdentity(
        app_id=identity.app_id,
        cloud_id=identity.cloud_id,
        account_id=account_id,
        installation_id=identity.installation_id,
        environment_id=identity.environment_id,
        actor_account_id=identity.actor_account_id,
        api_base_url=identity.api_base_url,
    )

def _a2a_error(request_id, code: int, message: str, reason: str | None = None, metadata: dict | None = None):
    error = {"code": code, "message": message}
    if reason:
        error["data"] = [{
            "@type": "type.googleapis.com/google.rpc.ErrorInfo",
            "reason": reason,
            "domain": "a2a-protocol.org",
            "metadata": metadata or {},
        }]
    return {"jsonrpc": "2.0", "id": request_id, "error": error}


def _a2a_task_ref(identity: ForgeIdentity, task_id: str):
    from .rovo_agent import scoped_task_document_id

    document_id = scoped_task_document_id(
        identity.cloud_id,
        identity.account_id,
        identity.installation_id,
        task_id,
    )
    return _firestore_client().collection("_rovo_agent_tasks").document(document_id)


@app.post("/a2a/json-rpc")
def rovo_a2a_json_rpc(
    payload: dict,
    identity: ForgeIdentity = Depends(_rovo_identity),
):
    """Handle Jira's authenticated A2A 1.0 JSON-RPC requests."""
    from .rovo_agent import (
        build_invocation_context,
        build_verified_findings_message,
        make_completed_task,
    )

    request_id = payload.get("id")
    if payload.get("jsonrpc") != "2.0" or not isinstance(payload.get("method"), str):
        return _a2a_error(request_id, -32600, "Invalid JSON-RPC request.")

    method = payload["method"]
    params = payload.get("params")
    if not isinstance(params, dict):
        return _a2a_error(request_id, -32602, "Invalid method parameters.")

    if method == "SendMessage":
        message = params.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("parts"), list):
            return _a2a_error(request_id, -32602, "A valid message with parts is required.")
        context_id = message.get("contextId")
        if context_id is not None and (not isinstance(context_id, str) or not context_id.strip()):
            return _a2a_error(request_id, -32602, "The context ID is invalid.")

        # Resolve the invoking Jira user to an explicitly paired Seepsight
        # membership. Never infer a company from the Jira site or issue content.
        task = None
        try:
            membership = resolve_active_membership(
                _firestore_client(),
                _firebase_auth_client(),
                identity.cloud_id,
                identity.account_id,
            )
        except TenantAccessError:
            # Preserve the Jira issue reference in the reply, but do not expose
            # workspace metadata or findings until identity pairing succeeds.
            issue = build_invocation_context(message)["jira_issue"]
            unlinked_lines = [
                "Seepsight Procurement Intelligence received your request."
            ]
            if issue:
                if issue.get("key"):
                    unlinked_lines.append(f"Jira issue: {issue['key']}")
                if issue.get("summary"):
                    unlinked_lines.append(f"Summary: {issue['summary']}")
            unlinked_lines.extend([
                "",
                "This Jira account is not linked to an active Seepsight company workspace.",
                "No company findings were accessed.",
                "An authorised Seepsight administrator must complete the account-linking process before Rovo can retrieve procurement evidence.",
                "No Jira issue or workflow data was changed.",
            ])
            task = make_completed_task(
                message,
                context_id,
                response_text=chr(10).join(unlinked_lines),
            )
        except Exception:
            return _a2a_error(request_id, -32603, "The Seepsight workspace could not be verified. Please retry.")

        if task is None:
            try:
                findings_result = list_latest_findings(
                    _firestore_client(), membership, identity, limit=10
                )
            except Exception:
                return _a2a_error(request_id, -32603, "The linked Seepsight findings are temporarily unavailable.")
            response_text = build_verified_findings_message(message, membership, findings_result)
            task = make_completed_task(message, context_id, response_text=response_text)

        try:
            _a2a_task_ref(identity, task["id"]).set({
                "task": task,
                "cloud_id": identity.cloud_id,
                "account_id": identity.account_id,
                "installation_id": identity.installation_id,
                "created_at": firestore.SERVER_TIMESTAMP,
            })
        except Exception:
            return _a2a_error(request_id, -32603, "The agent could not save this task. Please retry.")

        # This implementation completes the bounded retrieval synchronously.
        # Return the persisted terminal state rather than advertising background
        # work that is not actually running.
        return {"jsonrpc": "2.0", "id": request_id, "result": {"task": task}}

    if method in {"GetTask", "CancelTask"}:
        task_id = params.get("id")
        if not isinstance(task_id, str) or not task_id.strip() or len(task_id) > 128:
            return _a2a_error(request_id, -32602, "A valid task ID is required.")
        task_ref = _a2a_task_ref(identity, task_id)
        try:
            snapshot = task_ref.get()
            saved = snapshot.to_dict() if snapshot.exists else None
        except Exception:
            return _a2a_error(request_id, -32603, "The agent task store is temporarily unavailable.")
        if not saved or saved.get("cloud_id") != identity.cloud_id or saved.get("account_id") != identity.account_id or saved.get("installation_id") != identity.installation_id:
            return _a2a_error(
                request_id,
                -32001,
                "Task not found",
                "TASK_NOT_FOUND",
                {"taskId": task_id},
            )

        task = saved.get("task")
        if not isinstance(task, dict):
            return _a2a_error(request_id, -32001, "Task not found", "TASK_NOT_FOUND", {"taskId": task_id})

        if method == "CancelTask":
            state = task.get("status", {}).get("state")
            if state in {"TASK_STATE_COMPLETED", "TASK_STATE_FAILED", "TASK_STATE_CANCELED", "TASK_STATE_REJECTED"}:
                return _a2a_error(
                    request_id,
                    -32002,
                    "Task is not cancelable",
                    "TASK_NOT_CANCELABLE",
                    {"taskId": task_id},
                )
            return _a2a_error(request_id, -32002, "Task is not cancelable", "TASK_NOT_CANCELABLE", {"taskId": task_id})

        return {"jsonrpc": "2.0", "id": request_id, "result": task}

    return _a2a_error(request_id, -32601, "Method not found.")
