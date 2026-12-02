# AWS Lambda deployment preparation

Status: deployment configuration prepared only. **No AWS resources have been created or deployed.**

## Architecture

The existing FastAPI application remains the API. `app/lambda_handler.py` adapts it to AWS Lambda using Mangum, and `template.yaml` describes a Lambda function exposed through an API Gateway HTTP API.

This keeps the API routes and Forge FIT validation in the existing application. API Gateway is transport only; it does not replace the authentication checks in FastAPI.

## Important prerequisites — do not deploy until these are complete

1. Confirm the AWS Free plan and credit eligibility for every resource in the proposed stack. Free-plan service availability and promotional-credit coverage are separate checks. Review estimated charges in AWS before deployment.
2. Register the Forge app and replace its manifest placeholder with the real app ID. Supply that same real ID as the `ForgeAppId` deployment parameter.
3. Confirm the Firebase project and Firestore database used by Seepsight.
4. Create a Secrets Manager secret containing the Firebase service-account JSON for the correct Seepsight Firebase project. Do not commit or send the JSON key in chat. The SAM template grants the Lambda function read access only to the secret ARN supplied at deployment.
5. Implement and test AWS-to-Firebase authentication. The current Firebase Admin initialization uses Google Application Default Credentials, which are not automatically available inside AWS Lambda. Do not deploy expecting Firestore or Firebase Auth calls to work until this is addressed.
6. Configure Firestore indexes and pairing-code TTL as described in the existing project setup.
7. Confirm the API Gateway URL, then configure the Forge remote to that exact HTTPS host and restrict CORS to the actual Forge/Jira origins.

## Build and validate locally

From the repository `backend/` directory, install `requirements.txt` and run the existing test suite. For a local adapter smoke test, import `app.lambda_handler.handler`; do not expose a local server publicly.

## Deployment template

The SAM template in this directory creates one Python 3.12 Lambda function using the existing FastAPI app and one API Gateway HTTP API with a catch-all proxy route. It passes the ARN of a pre-created Firebase service-account secret to the function and grants read access to that specific secret.

The template does not create a Firebase service-account key or Secrets Manager secret. You must create the secret separately, supply its ARN, and review Secrets Manager pricing and credit eligibility before deployment. The template grants the Lambda function access to that specific secret ARN.

When prerequisites are satisfied, deploy from this directory using AWS SAM with an explicitly supplied registered Forge app ID. Review the change set and estimated costs before approving deployment. Do not use a placeholder app ID.

## Post-deployment verification

1. Confirm the API Gateway HTTPS URL is returned by the stack.
2. Verify `GET /healthz` returns the static liveness response.
3. Verify protected routes reject requests without a valid Forge Invocation Token.
4. Verify Firebase identity and Firestore access using a non-production test workspace.
5. Configure log redaction and alarms. Never log bearer tokens, pairing codes, Firebase tokens, or raw procurement evidence.
6. Only then update the Forge remote and test pairing using a development Jira site.

## Existing Google Cloud path

The original Cloud Run deployment runbook can be restored if Google Cloud billing is resolved. Choosing AWS does not require changing Firestore or abandoning Google services.
