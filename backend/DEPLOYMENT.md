# AWS Lambda deployment preparation

Status: deployment configuration prepared only. **No AWS resources have been created or deployed.**

## Architecture

The existing FastAPI application remains the API. `app/lambda_handler.py` adapts it to AWS Lambda using Mangum, and `template.yaml` describes a Lambda function exposed through an API Gateway HTTP API.

Firebase Auth and Firestore remain in the existing Seepsight Google project. AWS is only the proposed API runtime; it does not replace Firebase or Firestore.

## Authentication: keyless AWS-to-Google federation

The backend now supports Google Workload Identity Federation (WIF) from AWS. It uses the Lambda execution role's temporary AWS credentials to obtain short-lived Google credentials. It does not require a downloaded Firebase service-account private key or an AWS Secrets Manager secret.

The generated external-account configuration is non-secret metadata written to Lambda's temporary `/tmp` directory. The Google Auth library reads the temporary AWS credentials from the Lambda environment and exchanges a signed AWS STS identity request with Google STS.

Required runtime settings:
- `GOOGLE_WORKLOAD_IDENTITY_PROVIDER`: full provider resource name, for example `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL_ID/providers/PROVIDER_ID`.
- `GOOGLE_WIF_SERVICE_ACCOUNT`: dedicated Google service-account email to impersonate.
- `FIREBASE_PROJECT_ID`: fixed to `seepsight-hybrid-ai`.

Do not populate these with guessed values. Google-side setup must create a workload identity pool and AWS provider, restrict trust to the specific AWS account and Lambda role, and grant that federated principal permission to impersonate only the dedicated service account. The service account must receive only the Firebase Auth and Firestore permissions required by this API. Never grant Owner for convenience.

## Cost and billing gate — do not bypass

Google's official WIF setup guidance requires billing to be enabled on the Google Cloud project and the relevant IAM, Resource Manager, Service Account Credentials, and Security Token Service APIs to be enabled. Since the Google billing issue is unresolved, WIF cannot yet be completed or verified. Do not enable billing, upgrade AWS, create resources, or deploy without the user's explicit approval.

AWS Free-plan service availability and promotional-credit coverage are separate checks. Before any AWS deployment, verify each resource's eligibility and estimated cost. A $100 credit is not proof that every resource or usage is covered. No AWS resources have been created.

### AWS cost review for this template (December 2026)

The current template provisions only:
- One Lambda function (512 MB, arm64, maximum 30-second execution).
- One API Gateway HTTP API.
- One IAM execution role and its basic Lambda logging policy.
- The CloudWatch log group created by Lambda at first invocation.

AWS currently lists Lambda, API Gateway, IAM, CloudFormation, CloudWatch and CloudWatch Logs as available in the new Free-plan service catalogue. Availability is not the same as unlimited free usage; the actual account plan, region, credit balance, expiry and usage limits must be checked in the account before deployment.

Published standard Lambda allowances include 1 million requests and 400,000 GB-seconds per month. At this template's 512 MB memory setting, 400,000 GB-seconds would equal 800,000 seconds of total execution time per month. API Gateway's published HTTP API allowance is 1 million calls per month for eligible new customers for up to 12 months. These allowances are not a guarantee that this specific AWS account qualifies, and API Gateway usage beyond its allowance is normally charged.

Cost-control assumptions for the initial test deployment:
- Keep traffic low and test only with a development Jira site.
- Do not enable provisioned concurrency, a VPC/NAT gateway, custom domains, paid monitoring, extra storage, or additional AWS services.
- Do not increase Lambda memory or timeout without reviewing the cost impact.
- Review CloudWatch log volume and retention; do not log credentials, tokens, pairing codes, or procurement evidence.
- Check the AWS account plan and service eligibility, and confirm that the $100 credit applies to Lambda, API Gateway and any related charges in this account. If the account is on a paid plan or credit coverage is unclear, stop.
- Do not upgrade the account to access a service, and do not deploy until the user has confirmed the account's Free-plan status and current credit/usage details.

The public pricing pages are authoritative for current usage rates and allowances:
- AWS Lambda: https://aws.amazon.com/lambda/pricing/
- API Gateway: https://aws.amazon.com/api-gateway/pricing/
- AWS Free Tier and plan rules: https://aws.amazon.com/free/ and https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html

## Build and validate locally

From the repository `backend/` directory, install `requirements.txt` and run the existing test suite. The WIF unit tests validate the generated non-secret configuration only; they do not prove that a live Google federation exchange or Firestore request succeeds.

## Deployment prerequisites

1. Google billing issue resolved without an unapproved paid commitment.
2. Create the Google Workload Identity pool/provider and dedicated service account.
3. Create a narrowly scoped trust condition for the specific AWS Lambda execution role.
4. Deploying the template creates the stable IAM role `seepsight-jira-api-lambda`; read its exact ARN from the stack output `LambdaExecutionRoleArn`.
5. Configure the Google AWS provider to trust only that exact role/account, then grant the federated principal permission to impersonate the dedicated Google service account.
6. Set the two WIF runtime parameters using the real Google resource names.
7. Verify Firestore indexes and pairing-code TTL.
8. Confirm the API Gateway URL, then configure the Forge remote and restrict CORS to actual Forge/Jira origins.

## Post-deployment verification

1. Confirm the API Gateway HTTPS URL is returned by the stack.
2. Verify `GET /healthz` returns the static liveness response.
3. Verify protected routes reject requests without a valid Forge Invocation Token.
4. Verify WIF obtains short-lived credentials and Firebase Auth/Firestore access works in a non-production test workspace.
5. Confirm tenant isolation, audit events, and log redaction. Never log bearer tokens, pairing codes, Firebase tokens, or raw procurement evidence.
6. Only then test account pairing and Rovo against a development Jira site.

## Existing Google Cloud path

The original Cloud Run deployment route remains an option if Google billing is resolved. Choosing AWS does not require changing Firestore or abandoning Google services.
