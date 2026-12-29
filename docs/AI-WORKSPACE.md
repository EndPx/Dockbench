# Dockbench AI workspace

The console uses Dockbench's operations sidebar and a dark green AI surface. Overview carries the integration entry point. API Keys separates creation and its one-time reveal from the masked inventory. Usage brings model, source, time and debits into one table. Models lists the supported text chat contract and token rates. Playground pairs a conversation with a labeled composer and per-response usage.

See [the FigCraft wireframe](ai-workspace.figcraft) and [render](ai-workspace.png).

The API uses a Dockbench bearer key. The Playground uses the Dockbench session. Both use the existing Workers AI Free quota and sandbox credit ledger, alongside the legacy chat route. Usage reads completed debits and their recorded model and tokens.

## API contract

- An API key can have a total budget in sandbox credits and a list of allowed model IDs. The API filters `GET /v1/models` for that key and rejects requests for excluded models before sending them to the provider.
- A key budget includes settled charges and pending reservations. A new request needs room for its maximum cost and returns `429 api_key_budget_exceeded` if it cannot fit. Failed requests release the reservation. Existing keys retain access to all models with no per-key budget.

Use the HTTPS workspace origin followed by `/v1` as the base URL. Use a Dockbench API key in the HTTP Authorization bearer header. Keys can be revoked from the account that created them. A request already admitted before revocation may finish.

- `GET /v1/models` returns the available models in the OpenAI list format.
- `POST /v1/chat/completions` accepts a model ID and up to 32 text messages, totaling up to 3,000 UTF-8 bytes. The final message must be from the user. The endpoint supports nonstreaming responses with up to 384 output tokens. The response includes the provider's reported prompt and completion tokens.
- An optional `Idempotency-Key` HTTP header accepts 1–128 printable non-space ASCII characters. A completed request can be replayed within the same account with the same key and payload. Changing the payload returns 409. After a definitive provider failure, use a new key for a fresh attempt.
- The global quota admits two provider requests per UTC minute and 80 per UTC day across the API, Playground and legacy chat. Replaying a completed request consumes no additional provider call or credits.
- Usage includes account-scoped rows for settled debits. Pre-metering legacy charges can have empty token and model fields. Dates, sources and model filters apply on the server. The table returns up to the latest 100 matching charges.

| Model ID | Input per 1M tokens | Output per 1M tokens |
| --- | ---: | ---: |
| `workers-granite` | $0.017 | $0.112 |
| `workers-mistral` | $0.351 | $0.555 |

Dockbench bills in sandbox credits at a simulated $0.01 per credit. [Granite pricing](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/) · [Mistral pricing](https://developers.cloudflare.com/workers-ai/models/mistral-small-3.1-24b-instruct/)

## Staging and rollback

Use a staging hostname pinned to its own Dockbench backend binding and matching `DOCKBENCH_PUBLIC_ORIGIN`. Supply the dedicated gateway credential to the backend and the Worker through the staging secret store. Enable `DOCKBENCH_TOKEN_BILLING=1` and verify the session catalog and actual token usage from both Workers AI models. The `/v1` path must land on the Dockbench backend through that binding. Verify an unauthenticated request returns the API's JSON 401 and that the endpoint never redirects or serves the SPA.

Before promotion, capture the active Worker version, backend and asset hashes, database backup, migration versions and release tag. Compare those values at the promotion checkpoint. Keep the previous Worker, backend and frontend available as a matched rollback set. Apply migration 007 with the normal startup migrator. It adds API key storage, request provenance and finish reason fields and a usage index.

If rollback is required, restore the captured Worker, backend, assets and configuration together. Keep migration 007 and the existing ledger so settled debits and key revocations survive a later rollout. Smoke-check email login, sandbox credit replay, Deployments and the baseline AI route. Use the backup for database recovery if required by the incident.
