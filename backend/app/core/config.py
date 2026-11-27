from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", hide_input_in_errors=True)
    app_env: Literal["development", "production", "test"] = "development"
    mongodb_uri: SecretStr
    mongodb_database: str = "roommate"
    jwt_secret: SecretStr = Field(min_length=32)
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    bootstrap_username: str = "admin"
    bootstrap_password: SecretStr | None = None
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    cookie_secure: bool = False
    cookie_samesite: Literal["strict", "lax", "none"] = "strict"
    db_timeout_ms: int = 8000
    public_web_url: str = "https://room-room-810f.vercel.app"
    smtp_host: str | None = None
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from: str | None = None

    @model_validator(mode="after")
    def production_security(self):
        if self.app_env == "production" and not self.cookie_secure:
            raise ValueError("Production requires COOKIE_SECURE=true")
        if self.cookie_samesite == "none" and not self.cookie_secure:
            raise ValueError("Cross-site cookies require COOKIE_SECURE=true")
        try:
            web_url = urlsplit(self.public_web_url)
            valid_web_url = (
                web_url.scheme in ("http", "https")
                and bool(web_url.hostname)
                and not web_url.username
                and not web_url.password
                and web_url.path in ("", "/")
                and not web_url.query
                and not web_url.fragment
            )
        except ValueError:
            valid_web_url = False
        if not valid_web_url:
            raise ValueError(
                "PUBLIC_WEB_URL must be a website origin without credentials, paths, or query strings"
            )
        if self.app_env == "production" and web_url.scheme != "https":
            raise ValueError("Production password recovery requires PUBLIC_WEB_URL to use HTTPS")
        smtp_parts = (self.smtp_host, self.smtp_username, self.smtp_password, self.smtp_from)
        if any(smtp_parts) and not (self.smtp_host and self.smtp_from):
            raise ValueError("SMTP_HOST and SMTP_FROM are both required to enable email recovery")
        if (self.smtp_username is None) != (self.smtp_password is None):
            raise ValueError("SMTP_USERNAME and SMTP_PASSWORD must either both be set or both be empty")
        if self.app_env == "test":
            if not self.mongodb_database.startswith(("test_", "qa_")):
                raise ValueError("Automated tests require a test_ or qa_ database name")
        else:
            try:
                uri = urlsplit(self.mongodb_uri.get_secret_value())
                valid = (
                    uri.scheme == "mongodb+srv"
                    and bool(uri.hostname and uri.hostname.endswith(".mongodb.net"))
                    and bool(uri.username and uri.password)
                    and "<" not in self.mongodb_uri.get_secret_value()
                    and ">" not in self.mongodb_uri.get_secret_value()
                )
            except ValueError:
                valid = False
            if not valid:
                raise ValueError(
                    "Set MONGODB_URI to a complete MongoDB Atlas SRV connection string; local database mode is unavailable"
                )
        return self

    @property
    def email_recovery_enabled(self):
        return bool(self.smtp_host and self.smtp_from)
