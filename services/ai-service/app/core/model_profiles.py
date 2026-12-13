"""Server-owned model inventory. Prices in micro-USD per million tokens."""

from typing import NamedTuple

TEXT = "gpt-4o-mini-2024-07-18"
VISION = "gpt-4.1-mini-2025-04-14"
ENDPOINT = "https://api.openai.com/v1/chat/completions"


class Profile(NamedTuple):
    input_price: int
    output_price: int
    context: int
    max_output: int
    reasoning: bool = False
    image: bool = True
    structured: bool = True
    provider: str = "openai"
    endpoint: str = ENDPOINT


PROFILES = {
    TEXT: Profile(150000, 600000, 128000, 16384),
    VISION: Profile(400000, 1600000, 1047576, 32768),
    "gpt-6-luna": Profile(100000, 500000, 1050000, 128000, True),
    "gpt-5.4-nano-2026-03-17": Profile(200000, 1250000, 400000, 128000, True),
    "gpt-5.4-mini-2026-03-17": Profile(750000, 4500000, 400000, 128000, True),
}

# Input tokens, completion tokens, deadline in seconds. Retries are separate reservations.
LIMITS = {
    "read": (8192, 256, 2.5),
    "shadow": (16384, 1600, 12),
    "workout": (32768, 2500, 25),
    "nutrition": (32768, 2500, 25),
    "knowledge": (16384, 800, 22),
}
