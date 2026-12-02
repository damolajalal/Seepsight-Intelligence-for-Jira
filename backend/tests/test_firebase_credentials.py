import json

import pytest

from app import firebase_credentials


def test_uses_application_default_credentials_when_secret_not_configured(monkeypatch):
    monkeypatch.delenv("FIREBASE_SERVICE_ACCOUNT_SECRET_ARN", raising=False)
    firebase_credentials.firebase_credential.cache_clear()

    assert firebase_credentials.firebase_credential() is None


def test_loads_service_account_from_secrets_manager(monkeypatch):
    info = {
        "type": "service_account",
        "project_id": "seepsight-hybrid-ai",
        "private_key": "not-a-real-private-key",
        "client_email": "firebase-admin@example.invalid",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_SECRET_ARN", "arn:aws:secretsmanager:region:account:secret:firebase")
    firebase_credentials.firebase_credential.cache_clear()

    class FakeSecretsManager:
        def get_secret_value(self, SecretId):
            assert SecretId.endswith(":firebase")
            return {"SecretString": json.dumps(info)}

    monkeypatch.setattr(firebase_credentials.boto3, "client", lambda service: FakeSecretsManager())
    monkeypatch.setattr(firebase_credentials.credentials, "Certificate", lambda value: value)

    try:
        assert firebase_credentials.firebase_credential() == info
    finally:
        firebase_credentials.firebase_credential.cache_clear()


def test_rejects_malformed_secret_json(monkeypatch):
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT_SECRET_ARN", "arn:aws:secretsmanager:region:account:secret:firebase")
    firebase_credentials.firebase_credential.cache_clear()

    class FakeSecretsManager:
        def get_secret_value(self, SecretId):
            return {"SecretString": "{not-json"}

    monkeypatch.setattr(firebase_credentials.boto3, "client", lambda service: FakeSecretsManager())

    try:
        with pytest.raises(RuntimeError, match="not valid JSON"):
            firebase_credentials.firebase_credential()
    finally:
        firebase_credentials.firebase_credential.cache_clear()
