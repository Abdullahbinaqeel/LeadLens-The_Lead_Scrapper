"""Configuration catalogue (SDS 8.4). Values come from environment or backend/.env."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    data_dir: Path = BACKEND_DIR / "data"
    database_url: str = ""  # empty = SQLite file in data_dir

    # Discovery
    scraper_path: Path = PROJECT_DIR / "maps_scraper.js"
    node_binary: str = "node"
    discovery_idle_timeout_s: int = 900  # the scraper itself may cool down for 4-7 minutes
    discovery_max_runtime_s: int = 5400

    # AI (Groq)
    llm_api_key: SecretStr = SecretStr("")
    llm_model_id: str = "openai/gpt-oss-120b"
    llm_base_url: str = "https://api.groq.com/openai/v1"
    llm_timeout_s: float = 60

    # Performance measurements
    pagespeed_api_key: SecretStr = SecretStr("")

    # Website access rules
    user_agent: str = "AIL-LeadPlatform/1.0"
    request_timeout_s: float = Field(10, ge=1, le=30)
    max_retries: int = Field(2, ge=0, le=3)
    host_min_interval_s: float = 2.0
    max_response_bytes: int = 3_000_000
    render_enabled: bool = True
    analysis_workers: int = Field(4, ge=1, le=8)

    # Sessions
    cookie_secure: bool = False  # set true when served over HTTPS
    session_idle_minutes: int = 30
    lockout_minutes: int = 15
    max_failed_logins: int = 5
    allowed_hosts: str = "localhost,127.0.0.1"

    retention_months: int = 12
    run_worker: bool = True

    # Tests only: lets the fetcher reach a fixture server on loopback.
    allow_private_hosts: bool = False

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'leadlens.db').as_posix()}"

    @property
    def host_list(self) -> list[str]:
        return [h.strip() for h in self.allowed_hosts.split(",") if h.strip()]


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    return s
