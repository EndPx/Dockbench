# Dockbench API contract

[OpenAPI 3.1.1 specification](./openapi.json) · [Production ERD](./ERD.md) · [Container Hosting runbook](./CONTAINER-HOSTING-MPP.md) · [AI sandbox-credit reference](./AI-WORKSPACE.md)

This reference describes the live API at `https://dockbench.endpx.workers.dev`. The AI gateway and Container Hosting share a Go repository and an InstaBox VPS. Each product has a gateway and a payment process. Hosting also has an isolated container runtime. Both gateways use the existing Dockbench account and session stores. AI and Hosting store their payment sessions, receipts, and journals in separate payment stores.

Both products use the same Stellar payment-channel Wasm. Each funded session has its own contract address, deposit, and voucher state. The backend meters token usage for AI and whole running seconds for Hosting. The channel settles the signed amount to the merchant and returns the unused deposit.

## Choose a route and credential

| Request | Authentication |
| --- | --- |
| `GET /v1/models` and credit-funded `POST /v1/chat/completions` | Dockbench API key as `Authorization: Bearer …` |
| Stellar-funded `POST /v1/chat/completions` | A Privy bearer token linked to the account that opened the AI channel |
| Credit-funded `POST /api/ai/playground` | The first-party Dockbench session cookie |
| Stellar-funded `POST /api/ai/playground` | Dockbench session cookie and its linked Privy bearer token |
| `GET /api/ai/stellar/config` or `GET /api/hosting/stellar/config` | Dockbench session cookie |
| Other requests under `/api/ai/stellar` or `/api/hosting/stellar` | Dockbench session cookie and its linked Privy bearer token |

The browser gets its cookie from Dockbench's Privy sign-in flow. It sends the canonical `Origin` on dashboard POSTs. The `/v1/chat/completions` route works with bearer authentication alone and can be called from a server without an `Origin` header. The Hosting gateway currently admits the approved canary account and returns `404` for another signed-in account.

## Payment session lifecycle

Use `/api/ai/stellar` for AI or `/api/hosting/stellar` for compute as the prefix for the steps below. A payment session belongs to one account, one verified wallet, and one product.

1. Read `GET /config`, `GET /session`, and `GET /session/quote`. The quote returns the payer, available balance, and permitted budget in integer base units. Hosting clients also apply `hosting.reserveLimitBaseUnits` from config. One MOCKUSDC is 10,000,000 base units.
2. Start `POST /session/open` with `{"network":"stellar:testnet","asset":"MOCKUSDC","budgetBaseUnits":100000}` for a 0.01 MOCKUSDC reserve. Poll `GET /session/consent` while the open request is in progress. A `404` there can mean an approval has yet to arrive.
3. Validate each pending envelope against the displayed recipient, wallet, network, operation, budget, fee, and expiry. Submit `{sessionId,digest,signature}` to `POST /session/consent`. The API returns `202` when the submission is accepted. Confirm `stage: "open"` from `GET /session` before spending on the product. XLM network fees are separate from the MOCKUSDC reserve.
4. Use the service as described below. Then call `POST /session/close` with `{}` and read the returned state. A settled session has `stage: "close"` and a `data.closeHash`. Read `GET /settlements` for the durable receipt. For pagination, send the returned `nextCursor` as `?before=...` until it is empty.
5. To open a new channel, send the current settled `sessionId` to `POST /session/next`. The previous receipt stays in history.

A funded channel with no billable work follows the owner-approved refund flow. When close returns `data.recovery: "waiting-ledger"`, continue checking the session until `currentLedger` reaches `refundEligibleLedger`. Call close again and approve the pending refund operation. The session moves to `close` once the refund is confirmed.

## AI inference

Select `Dockbench-Payment: stellar-testnet-mockusdc` to pay from the current AI channel. Send one user message of up to 1,024 UTF-8 bytes, the model ID from `GET /api/ai/stellar/config`, and an `Idempotency-Key` of 16–64 characters from `[A-Za-z0-9_-]`. The response includes token counts and `dockbench_payment` with the charge, channel address, and receipt. Models and rates are served by config. The current Stellar model charges 11 base units per input token and 37 per output token.

```bash
curl https://dockbench.endpx.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer $PRIVY_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Dockbench-Payment: stellar-testnet-mockusdc' \
  -H 'Idempotency-Key: hosting-docs-ai-example-01' \
  --data '{"model":"@cf/ibm-granite/granite-4.0-h-micro","messages":[{"role":"user","content":"Explain container readiness in one sentence."}],"stream":false}'
```

Use the same key, model, and message to recover an unconfirmed response. Reusing the same key for different content or a different payment mode can return `409`. A successful replay keeps the original charge. When available after close, the replay includes `dockbench_payment.closeHash`.

For sandbox billing, omit the payment header or send `sandbox-credit`. The request accepts up to 32 text messages, a system message only in the first position, and up to 3,000 UTF-8 bytes across message content. The final message is from the user. The credit route accepts an optional idempotency key of 1–128 printable non-space ASCII characters. Both payment modes return non-streaming responses.

## Container Hosting

After the hosting channel opens, send `POST /api/hosting/stellar/session/start` with `{}`. The canary runs the preloaded QA image and admits one active workload. Read `GET /api/hosting/stellar/session/runtime` for `state`, readiness time, billable seconds, and the signed HTTPS `preview` URL while the workload runs.

The current rate is **1,000 base units per whole running second**. The **45-second limit** stops the workload. Metering starts at successful HTTP readiness and ends when the container stops. A failed launch creates no voucher. Send `POST /api/hosting/stellar/session/close` with `{}` to stop and settle, or settle after automatic stop. Retrying start reuses the runtime record. Retrying close after settlement returns the same receipt.

The production smoke test reserved 0.01 MOCKUSDC, measured two billable seconds, paid 0.0002 MOCKUSDC, and refunded 0.0098 MOCKUSDC. The settlement appears under Container Hosting in Usage. [Verified Stellar Testnet settlement](https://stellar.expert/explorer/testnet/tx/843b2a98cd9feeee34e5208ebf2e1737b49b407de617bcf0b57717d32aaa5bbe)

## Read errors and recover

- `401` means the route requires a valid credential. `403` can indicate a failed origin, identity, or signature check.
- `409` indicates a state conflict, changed quote, in-progress operation, or a request key bound to different input. Read the current session or replay the original AI request as appropriate.
- `410` means a pending approval expired. Fetch the new state before signing again.
- `429` means a request quota or API key budget was reached.
- `502` or `503` can indicate an unconfirmed action or an unavailable service. Reconcile the existing session or request before starting another.
