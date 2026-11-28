# AI service

FastAPI service for context building, deterministic rules, retrieval, structured recommendation generation, and output validation.

The service never writes business state directly. Spring Boot authenticates requests, builds the allowed data scope, persists AI runs, validates recommendations, and controls approval.

Planned internal packages:

- `api`: HTTP endpoints and dependencies
- `core`: configuration and logging
- `schemas`: structured request and response models
- `services/context_builder`: transforms approved backend context
- `services/recommendation`: recommendation use cases
- `services/validation`: output and safety validation
- `rag`: retrieval, embeddings, chunking, and knowledge access
- `rules`: deterministic fitness and data-quality rules
- `prompts`: versioned prompt templates
- `integrations`: LLM, embedding, and vision providers

## F02 OpenAI workout proposals

Set `F02_PROVIDER=openai` in this service's ignored `.env`. It shares `OPENAI_API_KEY`,
`OPENAI_API_URL` and `OPENAI_MODEL` with F01 (default model `gpt-4o-mini-2024-07-18`).
The key stays on the server. `F02_PROVIDER=simulated` is an explicit test/demo mode;
OpenAI failures never fall back to simulation. Unknown provider names fail closed.

The Spring backend must use `AI_SERVICE_MODE=http`, `AI_SERVICE_BASE_URL=http://127.0.0.1:8000`
and the matching `AI_INTERNAL_SERVICE_KEY`. Set `AI_READ_TIMEOUT_MS=90000` in the root `.env`;
the provider deadline is `F02_OVERALL_TIMEOUT_SECONDS=60`. Restart both services after changes.
The development launchers load these backend values from the root `.env`.

Spring supplies active catalog candidates with names, difficulty, muscles and required
equipment. The request includes `candidateVariations` alongside `candidateVariationIds`.
Candidates are bounded to 80 variations from the first 100 active catalog exercises.
Equipment is checked per variation so equipment-free exercises are included for bodyweight
training. Only REQUIRED equipment is mandatory; ALTERNATIVE and OPTIONAL items are not.
Beginner difficulty is checked before sending candidates to the model.
An empty eligible catalog is an error, never a reason to invent exercise IDs.

OpenAI receives a strict JSON schema derived from the response model, with `store=false`.
Student/goal/coaching identifiers are omitted from model input. Preferences may contain
user-written text, so users should avoid including identifying information there.
The service checks catalog IDs, session counts/time budget, rep ranges, supervision,
unknown absolute loads and conservative return-to-training volume. These structural checks
do not certify clinical suitability; specialist evaluation remains a release gate.

Successful responses include server-generated `generationMetadata` (provider, model,
prompt version and measured usage). Spring persists it with the AI Run output and records
measured tokens. Existing authorization, source guards, PENDING review and Accept-and-Apply
remain responsible for business state. No provider call runs inside the apply transaction.

Tests: `.venv/Scripts/python.exe -m pytest tests/test_f02_provider.py tests/test_openai_f02_provider.py`.
Tests use mocked HTTP and never require a real API key. See the
[OpenAI Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=chat)
for the strict schema format.
