from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    demo_mode: bool = True
    secret_key: str = "change-me-local-only-secret-key-32chars"
    database_url: str = "postgresql+psycopg://eventra:eventra@localhost:55433/eventra"
    test_database_url: str = "postgresql+psycopg://eventra:eventra@localhost:55433/eventra_test"

    s3_endpoint: str = "http://localhost:9300"
    s3_access_key: str = "eventra"
    s3_secret_key: str = "eventra-secret"
    s3_bucket: str = "eventra"
    # "s3" (MinIO / S3 compatible) or "local" (filesystem; used by unit tests only)
    storage_backend: str = "s3"
    local_storage_dir: str = "/tmp/eventra-objects"

    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    llm_embedding_model: str = ""
    llm_timeout_seconds: float = 60.0

    cookie_secure: bool = False
    session_hours: int = 12
    allowed_fetch_schemes: str = "https,http"
    fixtures_dir: str = "/fixtures"
    email_transport: str = ""

    max_upload_mb: int = 50
    max_pages: int = 300
    fetch_timeout_seconds: float = 15.0
    fetch_max_bytes: int = 2 * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_base_url and self.llm_model)


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_production:
        if s.secret_key.startswith("change-me") or len(s.secret_key) < 32:
            raise RuntimeError("Production requires a strong SECRET_KEY")
        if not s.cookie_secure:
            raise RuntimeError("Production requires COOKIE_SECURE=true")
    return s
