from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_podatki() -> Path:
    return Path(__file__).resolve().parents[3] / "podatki"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "NN Outage Analyzer"
    cors_allow_origins: str = "http://localhost:5173"
    podatki_root: Path = Field(default_factory=_default_podatki)
    data_year: int = 2025
    grid_outage_min_fraction: float = 0.08


settings = Settings()
