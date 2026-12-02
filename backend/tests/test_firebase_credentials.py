import json

import pytest

from app import firebase_credentials


def test_uses_application_default_credentials_when_wif_not_configured(monkeypatch):
    monkeypatch.delenv("GOOGLE_WORKLOAD_IDENTITY_PROVIDER", raising=False)
    monkeypatch.delenv("GOOGLE_WIF_SERVICE_ACCOUNT", raising=False)
    firebase_credentials.firebase_credential.cache_clear()

    assert firebase_credentials.firebase_credential() is None


def test_builds_keyless_aws_wif_configuration(monkeypatch, tmp_path):
    provider = (
        "projects/123456789/locations/global/workloadIdentityPools/seepsight-aws/"
        "providers/aws-lambda"
    )
    monkeypatch.setenv("GOOGLE_WORKLOAD_IDENTITY_PROVIDER", provider)
    monkeypatch.setenv("GOOGLE_WIF_SERVICE_ACCOUNT", "seepsight-runtime@example.iam.gserviceaccount.com")
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "seepsight-hybrid-ai")
    monkeypatch.setattr(firebase_credentials, "Path", lambda value: tmp_path / "wif.json")
    monkeypatch.setattr(
        firebase_credentials.credentials,
        "ApplicationDefault",
        lambda: "application-default-credential",
    )
    firebase_credentials.firebase_credential.cache_clear()

    try:
        assert firebase_credentials.firebase_credential() == "application-default-credential"
        config = json.loads((tmp_path / "wif.json").read_text(encoding="utf-8"))
        assert config["type"] == "external_account"
        assert config["audience"] == f"//iam.googleapis.com/{provider}"
        assert config["subject_token_type"] == "urn:ietf:params:aws:token-type:aws4_request"
        assert config["service_account_impersonation_url"].endswith(
            "seepsight-runtime@example.iam.gserviceaccount.com:generateAccessToken"
        )
    finally:
        firebase_credentials.firebase_credential.cache_clear()


def test_rejects_partial_wif_configuration(monkeypatch):
    monkeypatch.setenv("GOOGLE_WORKLOAD_IDENTITY_PROVIDER", "projects/123/locations/global/workloadIdentityPools/p/providers/a")
    monkeypatch.delenv("GOOGLE_WIF_SERVICE_ACCOUNT", raising=False)
    firebase_credentials.firebase_credential.cache_clear()

    try:
        with pytest.raises(RuntimeError, match="Both Google Workload Identity"):
            firebase_credentials.firebase_credential()
    finally:
        firebase_credentials.firebase_credential.cache_clear()


def test_rejects_invalid_wif_provider(monkeypatch):
    monkeypatch.setenv("GOOGLE_WORKLOAD_IDENTITY_PROVIDER", "not-a-provider")
    monkeypatch.setenv("GOOGLE_WIF_SERVICE_ACCOUNT", "runtime@example.iam.gserviceaccount.com")
    firebase_credentials.firebase_credential.cache_clear()

    try:
        with pytest.raises(RuntimeError, match="full provider resource name"):
            firebase_credentials.firebase_credential()
    finally:
        firebase_credentials.firebase_credential.cache_clear()
