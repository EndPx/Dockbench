# Dockbench API contract

[OpenAPI 3.1.1 specification](./openapi.json) · [Production ERD](./ERD.md) · [Container Hosting runbook](./CONTAINER-HOSTING-MPP.md)

This reference describes the live API at `https://dockbench.endpx.workers.dev`. AI Router and Container Hosting use separate Stellar MPP Session channels and payment records. Each channel has its own contract address, reserve, and voucher state. Settlement pays the provider for metered use and returns the unused reserve to the funding wallet.

## Choose a route and credential

| Request | Authentication |
| --- | --- |
| `GET /v1/models` | Dockbench API key as `Authorization: Bearer …` |
| `POST /v1/chat/completions` | Dockbench API key as `Authorization: Bearer …` and the linked Privy token as `Dockbench-Privy-Token` |
| `POST /api/ai/playground` | Dockbench session cookie and the linked Privy bearer token |
| `GET /api/ai/stellar/config` or `GET /api/hosting/stellar/config` | Dockbench session cookie |
| Other requests under `/api/ai/stellar` or `/api/hosting/stellar` | Dockbench session cookie and the linked Privy bearer token |

Privy sign-in creates the dashboard session. Dashboard POST requests use the Dockbench origin. Server clients can call `/v1/chat/completions` with the listed headers. Both completion routes require `Dockbench-Payment: stellar-testnet-mockusdc`. For Hosting, read `/api/hosting/stellar/config` to check access and `acceptNew` before funding a channel.

## Payment session lifecycle

Use the `/api/ai/stellar` prefix for AI or `/api/hosting/stellar` for Hosting. A session belongs to one account, one wallet, and one product.

1. Read `GET /config`, `GET /session`, and `GET /session/quote`. The quote gives the payer, balance, and budget in base units. One MOCKUSDC is 10,000,000 base units. Use the product config and available balance to choose a reserve.
2. Call `POST /session/open` with `network: "stellar:testnet"`, `asset: "MOCKUSDC"`, and an integer `budgetBaseUnits`. The current Hosting reserve range is **208,333 to 300,000 base units**. Poll `GET /session/consent` while the open request is active.
3. Check the displayed wallet, network, operation, recipient, reserve, fees, and expiry before approving. Send `{sessionId,digest,signature}` to `POST /session/consent`. Confirm `stage: "open"` in `GET /session`. The wallet shows Testnet XLM fees separately.
4. Use the service, then send `POST /session/close` with `{}`. A settled session has `stage: "close"` and a `data.closeHash`. Read `GET /settlements` for the saved receipt. Send `?before=<nextCursor>` for the next page.
5. To start another channel, send the settled `sessionId` to `POST /session/next`. The previous receipt stays in history.

A funded channel with zero billable usage uses the wallet-approved refund flow. If close returns `data.recovery: "waiting-ledger"`, check the session until `currentLedger` reaches `refundEligibleLedger`. Call close again and approve the pending refund.

## AI inference

Open a funded AI channel for the account. Use one user message up to 1,024 UTF-8 bytes and a public model ID from `GET /v1/models`. Send an `Idempotency-Key` with 16 to 64 letters, digits, underscores, or hyphens. The response includes input and output token counts and `dockbench_payment` with the charge, channel, and payment receipt. Use the AI model catalog to check rates before sending a request.

```bash
curl --fail-with-body https://dockbench.endpx.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer $DOCKBENCH_API_KEY" \
  -H "Dockbench-Privy-Token: $DOCKBENCH_PRIVY_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Dockbench-Payment: stellar-testnet-mockusdc' \
  -H 'Idempotency-Key: judge-inference-0001' \
  --data '{"model":"qwen-coder","messages":[{"role":"user","content":"Explain container readiness in one sentence."}],"stream":false}'
```

Retry an unconfirmed request with the same key, model, and message. Reusing the key for different content can return `409`. A replay keeps the original charge and can include `dockbench_payment.closeHash` once the channel settles.

## Container Hosting

Open a funded Hosting channel. Send `POST /api/hosting/stellar/session/start` with the public image reference.

```json
{
  "image": "docker.io/jmalloc/echo-server@sha256:570755f0da89771405f3e1012f7bcca1f7ee8797d6e53ba09f7c8754da65a5a4"
}
```

Dockbench accepts public Linux amd64 images from Docker Hub, GHCR, and Quay. Port detection uses the image metadata. If it returns `HOSTING_HTTP_PORT_REQUIRED`, retry with the explicit internal HTTP port in `port`. Read `GET /api/hosting/stellar/session/runtime` for the state, selected port, billable seconds, and signed HTTPS preview. The pilot permits one active container at a time.

Hosting charges **1 MOCKUSDC per 24 hours**, prorated by whole running seconds. For a new channel, calculate the charge as `floor(seconds * hosting.dailyRateBaseUnits / 86400)`. The limit is **1,800 seconds**, and the maximum runtime charge is **208,333 base units**. Read `dailyRateBaseUnits` and `maxSeconds` from config for this tariff.

Billing starts after the HTTP readiness check and stops at container termination. A failed start leaves the unused reserve eligible for the refund flow. Use `POST /api/hosting/stellar/session/close` to stop and settle, or settle after the runtime limit stops the container. Start retries return the existing runtime record. Close retries return the existing settlement.

The production walkthrough ran for 71 billable seconds. The channel paid 0.0008217 MOCKUSDC and returned 0.0291783 MOCKUSDC. The QA run covers the 1,800-second boundary. [Testnet settlement](https://stellar.expert/explorer/testnet/tx/5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f) · [Runtime QA](https://github.com/EndPx/Dockbench/actions/runs/52760648171)

## Read errors and recover

- `401` means the request needs a valid credential. `403` can indicate an origin, identity, or signature mismatch.
- `402` on an AI completion means it needs the Stellar payment selection and a funded channel.
- `404` can mean a product is unavailable for the current account or a pending approval has not appeared.
- `409` can mean the quote changed, the session is busy, admission is paused, or a request key already belongs to another payload. Check the current session before retrying.
- `410` means an approval expired. Fetch the current approval before signing.
- `429` means a request limit was reached.
- `502` or `503` can indicate an unconfirmed action or an unavailable service. Reconcile the existing request before starting another.
