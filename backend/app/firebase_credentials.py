"""Keyless Firebase Admin credentials for AWS Lambda via Google WIF."""

from functools import lru_cache
import json
import os
from pathlib import Path

from firebase_admin import credentials


@lru_cache(maxsize=1)
def firebase_credential():
    """Use AWS-to-Google Workload Identity Federation when configured.

    The generated external-account file contains non-secret configuration only.
    AWS temporary credentials are read from the Lambda execution environment by
    google-auth; no Firebase private key or Secrets Manager secret is required.
    """
    provider = os.getenv("GOOGLE_WORKLOAD_IDENTITY_PROVIDER", "").strip()
    service_account = os.getenv("GOOGLE_WIF_SERVICE_ACCOUNT", "").strip()
    if not provider and not service_account:
        return None
    if not provider or not service_account:
        raise RuntimeError("Both Google Workload Identity provider and service account must be configured.")

    expected_prefix = "projects/"
    required_parts = ("/locations/global/workloadIdentityPools/", "/providers/")
    if not provider.startswith(expected_prefix) or not all(part in provider for part in required_parts):
        raise RuntimeError("Google Workload Identity provider must be a full provider resource name.")
    if not service_account.endswith(".iam.gserviceaccount.com") or "@" not in service_account:
        raise RuntimeError("Google WIF service account email is invalid.")

    audience = f"//iam.googleapis.com/{provider}"
    config = {
        "type": "external_account",
        "audience": audience,
        "subject_token_type": "urn:ietf:params:aws:token-type:aws4_request",
        "token_url": "https://sts.googleapis.com/v1/token",
        "service_account_impersonation_url": (
            "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"
            f"{service_account}:generateAccessToken"
        ),
        "credential_source": {
            "environment_id": "aws1",
            "region_url": "http://169.254.169.254/latest/meta-data/placement/availability-zone",
            "url": "http://169.254.169.254/latest/meta-data/iam/security-credentials",
            "regional_cred_verification_url": (
                "https://sts.{region}.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15"
            ),
        },
    }

    config_path = Path("/tmp/seepsight-google-wif.json")
    config_path.write_text(json.dumps(config), encoding="utf-8")
    config_path.chmod(0o600)
    os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = str(config_path)
    os.environ["GOOGLE_CLOUD_PROJECT"] = os.getenv("FIREBASE_PROJECT_ID", "seepsight-hybrid-ai")
    return credentials.ApplicationDefault()
