from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    service_name: str = "fitness-coaching-ai-service"
    environment: str = "development"
    internal_service_key: str = "dev-ai-internal-key-change-me"
    backend_base_url: str = "http://localhost:8080"
    backend_internal_retrieval_enabled: bool = True
    f01_mock_enabled: bool = True
    f01_prompt_version: str = "v1.0"
    f01_rule_version: str = "f01-rule-v1"
    f01_model: str = "simulated-f01-v1"
    f01_provider: str = "simulated"
    f02_provider: str = "simulated"
    f02_overall_timeout_seconds: float = 60.0

    # Shared OpenAI settings (F01 knowledge and F02 workout proposals).
    openai_api_key: SecretStr = SecretStr("")
    openai_api_url: str = "https://api.openai.com/v1/chat/completions"
    openai_model: str = "gpt-4o-mini-2024-07-18"
    openai_store: bool = False
    openai_connect_timeout_seconds: float = 5.0
    openai_read_timeout_seconds: float = 12.0
    openai_max_retries: int = 1
    openai_overall_timeout_seconds: float = 22.0

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
