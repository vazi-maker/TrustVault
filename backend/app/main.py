import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.middleware.cors import CORSMiddleware

from app import models  # noqa: F401
from app.database import Base, engine, settings
from app.migrations import run_idempotent_migrations
from app.realtime import connection_manager
from app.routers.audit import router as audit_router
from app.routers.auth import router as auth_router
from app.routers.documents import router as documents_router
from app.routers.ws import router as ws_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("trustvault.main")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    connection_manager.set_event_loop(asyncio.get_running_loop())
    Base.metadata.create_all(bind=engine)
    try:
        run_idempotent_migrations(engine)
    except Exception:
        logger.exception("Failed to run startup migrations")
    yield


app = FastAPI(
    title="TrustVault API",
    description="Secure Document Sharing Platform",
    version="1.0.0",
    docs_url="/docs" if settings.ENVIRONMENT.lower() != "production" else None,
    openapi_url=(
        "/openapi.json" if settings.ENVIRONMENT.lower() != "production" else None
    ),
    lifespan=lifespan,
)

allowed_origins = [
    origin.strip()
    for origin in settings.CORS_ORIGINS.split(",")
    if origin.strip()
]

# In non-production local development, allow any localhost/127.0.0.1 port
# (e.g., Vite fallback ports 5174/5175) without weakening production CORS.
dev_origin_regex = (
    r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    if settings.ENVIRONMENT.lower() != "production"
    else None
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=dev_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Content-Disposition"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled server exception: %s", exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )


app.include_router(auth_router)
app.include_router(documents_router)
app.include_router(audit_router)
app.include_router(ws_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to TrustVault API",
        "status": "Running",
    }


@app.get("/health")
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "healthy",
            "database": "connected",
        }

    except Exception:
        logger.exception("Database health check failed")
        return JSONResponse(
            status_code=503,
            content={
                "status": "unhealthy",
                "database": "connection failed",
            },
        )
