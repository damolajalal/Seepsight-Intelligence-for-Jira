"""Secure Firebase Admin credential selection for AWS and Google runtimes."""

from functools import lru_cache
import json
import os

import boto3
from firebase_admin import credentials


@lru_cache(maxsize=1)
def firebase_credential():
    """Load a Firebase service-account secret when configured; otherwise use ADC.

    On AWS, set FIREBASE_SERVICE_ACCOUNT_SECRET_ARN and grant the Lambda
    execution role secretsmanager:GetSecretValue for that one secret.
    SecretString must contain the Firebase service-account JSON document.
    """
    secret_arn = os.getenv("FIREBASE_SERVICE_ACCOUNT_SECRET_ARN", "").strip()
    if not secret_arn:
        return None

    response = boto3.client("secretsmanager").get_secret_value(SecretId=secret_arn)
    secret_string = response.get("SecretString")
    if not isinstance(secret_string, str) or not secret_string.strip():
        raise RuntimeError("Firebase credential secret is empty or not a text secret.")

    try:
        service_account_info = json.loads(secret_string)
    except json.JSONDecodeError as exc:
        raise RuntimeError("Firebase credential secret is not valid JSON.") from exc

    if not isinstance(service_account_info, dict):
        raise RuntimeError("Firebase credential secret must contain a JSON object.")

    required = {"type", "project_id", "private_key", "client_email", "token_uri"}
    if not required.issubset(service_account_info):
        raise RuntimeError("Firebase credential secret is missing required service-account fields.")

    expected_project = os.getenv("FIREBASE_PROJECT_ID", "").strip()
    actual_project = service_account_info.get("project_id", "").strip()
    if expected_project and actual_project != expected_project:
        raise RuntimeError("Firebase credential secret belongs to an unexpected Firebase project.")

    return credentials.Certificate(service_account_info)
