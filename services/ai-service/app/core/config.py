import os
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.model_profiles import ENDPOINT, TEXT, VISION

_AI_SERVICE_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    service_name: str = "fitness-coaching-ai-service"
    environment: str = "development"
    internal_service_key: str = "dev-ai-internal-key-change-me"
    backend_base_url: str = "http://localhost:8080"
    backend_internal_retrieval_enabled: bool = True
    semantic_classifier_provider: str = "disabled"
    semantic_qa_approved: bool = False
    qa_task_limits: dict[str,int] = {}
    qa_stop_outbound: bool = False
    qa_shadow_enabled: bool = False
    qa_shadow_model: str = TEXT
    semantic_qa_model: str = ""
    semantic_qa_ledger: str = ""
    semantic_qa_requests: int = 0
    semantic_qa_budget_micros: int = 0
    semantic_qa_input_micros_per_million: int = 0
    semantic_qa_output_micros_per_million: int = 0
    f01_mock_enabled: bool = True
    f01_prompt_version: str = "v1.0"
    f01_rule_version: str = "f01-rule-v1"
    f01_model: str = "simulated-f01-v1"
    f01_provider: str = "simulated"
    f02_provider: str = "simulated"
    f02_overall_timeout_seconds: float = 60.0

    # Shared OpenAI settings (F01 knowledge and F02 workout proposals).
    openai_api_key: SecretStr = SecretStr("")
    openai_api_url: str = ENDPOINT
    openai_model: str = TEXT
    openai_store: bool = False
    openai_connect_timeout_seconds: float = 5.0
    openai_read_timeout_seconds: float = 12.0
    openai_max_retries: int = 1
    openai_max_completion_tokens: int = 800
    openai_overall_timeout_seconds: float = 22.0

    # AG-M2: Rerank, MMR, and Context Budget flags (disabled by default)
    rag_rerank_enabled: bool = False
    rag_rerank_url: str = ""
    rag_rerank_api_key: SecretStr = SecretStr("")
    rag_rerank_model: str = "rerank-multilingual-v3.0"
    rag_rerank_timeout_seconds: float = 4.0
    rag_mmr_enabled: bool = False
    rag_mmr_lambda: float = 0.7
    rag_context_max_chars: int = 8000
    rag_search_min_top_k: int = 5

    # IMG-LLM: Exercise image recognition via single-turn LLM Vision (disabled by default)
    ai_exercise_image_enabled: bool = False
    exercise_image_vision_provider: str = "auto"  # "auto" (follows f01_provider), "openai", or "simulated"
    exercise_image_vision_model: str = VISION
    exercise_image_vision_detail: str = "high"
    exercise_image_vision_max_completion_tokens: int = 300
    exercise_image_vision_timeout_seconds: float = 20.0
    exercise_image_vision_max_retries: int = 2
    exercise_image_vision_base_backoff_seconds: float = 1.0
    exercise_image_vision_max_backoff_seconds: float = 30.0
    exercise_image_max_concurrency: int = 2
    exercise_image_max_queue_size: int = 8
    exercise_image_queue_timeout_seconds: float = 5.0
    exercise_image_inference_timeout_seconds: float = 30.0
    exercise_image_max_bytes: int = 10 * 1024 * 1024

    # WF-16: InBody report image extraction via single-turn LLM Vision (disabled by default)
    ai_inbody_extract_enabled: bool = False
    inbody_vision_provider: str = "auto"  # "auto" (follows f01_provider), "openai", or "simulated"
    inbody_vision_model: str = VISION
    inbody_vision_detail: str = "high"
    inbody_vision_max_completion_tokens: int = 2500
    inbody_vision_timeout_seconds: float = 25.0
    inbody_vision_max_retries: int = 2
    inbody_vision_base_backoff_seconds: float = 1.0
    inbody_vision_max_backoff_seconds: float = 30.0

    # WF-21: Range-based workout plan generation (disabled in Spring by default; simulated in dev/test)
    plan_range_provider: str = "auto"  # "auto" (follows f02_provider), "openai", or "simulated"
    agent_v14_profiles: dict[str, dict] = {}
    plan_range_model: str = TEXT
    plan_range_max_completion_tokens: int = 2500
    plan_range_timeout_seconds: float = 25.0
    plan_range_max_retries: int = 1
    plan_range_base_backoff_seconds: float = 0.5
    plan_range_max_backoff_seconds: float = 5.0

    # WF-26: Nutrition meal plan structure proposal (WF-O02 L2; disabled in Spring by default)
    nutrition_meal_plan_provider: str = "auto"
    nutrition_meal_plan_model: str = TEXT
    nutrition_meal_plan_max_completion_tokens: int = 2500
    nutrition_meal_plan_timeout_seconds: float = 25.0
    nutrition_meal_plan_max_retries: int = 1
    nutrition_meal_plan_base_backoff_seconds: float = 0.0
    nutrition_meal_plan_max_backoff_seconds: float = 5.0

    model_config = SettingsConfigDict(
        env_file=_AI_SERVICE_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )


# Offline workers must never source a key or backend URL from the development file.
settings = Settings(_env_file=None) if os.environ.get("AI_TEST_MODE") == "true" else Settings()
