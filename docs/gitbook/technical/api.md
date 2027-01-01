# API and Access

The browser dashboard uses a Dockbench session and the linked Privy identity for protected Testnet payment actions. Server clients use a Dockbench API key and the linked Privy token for the OpenAI-compatible completion route.

| Use | Entry point |
| --- | --- |
| List models | `GET /v1/models` |
| Send an API completion | `POST /v1/chat/completions` |
| Manage an AI payment session | `/api/ai/stellar/session` |
| Manage a Hosting payment session | `/api/hosting/stellar/session` |

Start with the [API contract](https://github.com/EndPx/Dockbench/blob/main/docs/API-CONTRACT.md). Preserve the original idempotency key when retrying the same AI request after an ambiguous outcome.
