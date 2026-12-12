import logging
from pathlib import Path
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import declarative_base, sessionmaker

logger = logging.getLogger("trustvault.database")

BASE_DIR = Path(__file__).resolve().parents[1]

INSECURE_JWT_DEFAULTS = {
    "",
    "local-development-only-change-this",
    "GENERATE_A_LONG_RANDOM_SECRET",
    "development-only-change-this-key",
    "secret",
    "changeme",
}


class Settings(BaseSettings):
    ENVIRONMENT: str = "development"

    DB_HOST: str = "localhost"
    DB_PORT: int = 5432
    DB_NAME: str = "trustvault"
    DB_USER: str = "postgres"
    DB_PASSWORD: str = ""
    DATABASE_URL: Optional[str] = None

    JWT_SECRET_KEY: str = "local-development-only-change-this"
    ACCESS_TOKEN_EXPIRE_HOURS: int = 24

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    MAX_UPLOAD_SIZE_MB: int = 10
    UPLOAD_DIR: Optional[str] = None

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        extra="ignore",
    )


settings = Settings()

if settings.ENVIRONMENT.lower() == "production":
    if (
        settings.JWT_SECRET_KEY in INSECURE_JWT_DEFAULTS
        or len(settings.JWT_SECRET_KEY) < 32
    ):
        raise RuntimeError(
            "Production requires a strong JWT_SECRET_KEY (at least 32 characters)."
        )
    if "*" in settings.CORS_ORIGINS:
        raise RuntimeError(
            "Wildcard '*' is not allowed in CORS_ORIGINS in production."
        )
else:
    if settings.JWT_SECRET_KEY in INSECURE_JWT_DEFAULTS:
        logger.warning(
            "Using development fallback JWT_SECRET_KEY. Set a strong JWT_SECRET_KEY in .env before deployment."
        )


def build_database_url():
    if settings.DATABASE_URL:
        return settings.DATABASE_URL
    return URL.create(
        drivername="postgresql+psycopg2",
        username=settings.DB_USER,
        password=settings.DB_PASSWORD,
        host=settings.DB_HOST,
        port=settings.DB_PORT,
        database=settings.DB_NAME,
    )


DATABASE_URL = build_database_url()

engine_kwargs = {"pool_pre_ping": True}
if isinstance(DATABASE_URL, str) and DATABASE_URL.startswith("sqlite"):
    engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(DATABASE_URL, **engine_kwargs)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
