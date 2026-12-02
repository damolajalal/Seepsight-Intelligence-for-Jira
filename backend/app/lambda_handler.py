"""AWS Lambda adapter for the existing FastAPI application."""

from mangum import Mangum

from .main import app

# API Gateway HTTP API payload format 2.0 is supported by Mangum.
handler = Mangum(app, lifespan="off")
