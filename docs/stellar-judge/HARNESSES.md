# Codex CLI and Claude Code smoke test with Dockbench MOCKUSDC

Use the full Dockbench checkout at the implementation revision with a dedicated PostgreSQL database and isolated Redis. Build the Go backend and the Vite frontend there. Start the pinned Qwen runtime on loopback port 18181 and prepare the channel WASM as in [RUN.md](RUN.md#reproduce-a-new-testnet-session).

Set `DATABASE_URL` and `REDIS_URL` privately. Set `DOCKBENCH_STELLAR_TESTNET=1`, `DOCKBENCH_STELLAR_ASSET=MOCKUSDC`, and `DOCKBENCH_STATIC_DIR` to the Vite output. Set `DOCKBENCH_STELLAR_DEMO_EMAIL` to the synthetic workspace account. Use absolute paths for `DOCKBENCH_STELLAR_SESSION_ROOT` (private, writable directory), `DOCKBENCH_STELLAR_NODE`, `DOCKBENCH_STELLAR_LAUNCHER` (the local MPP launcher), `DOCKBENCH_CHANNEL_WASM`, and `DOCKBENCH_STELLAR_MOCK_ISSUER_FILE` (private Testnet issuer signer). Set `DOCKBENCH_STELLAR_CHAT_KEY` to a private scoped key of at least 32 characters and leave `DOCKBENCH_PUBLIC_ORIGIN` unset. Use `DOCKBENCH_API_ADDR=127.0.0.1:18193` for Codex and `127.0.0.1:18194` for Claude.

Start the backend, register the configured synthetic account and open Chat. Use distinct demo accounts, private session roots and scoped chat keys for the two clients. The journal runner shares loopback port 18185, so open, use, and close the two sessions sequentially.

1. In Dockbench, open and fund the first Testnet channel with 1 MOCKUSDC before calling the harness.
2. Send text prompts through the same scoped key for the life of the funded channel. Each request passes its final user message to the model and returns after the adapter records the new cumulative MPP voucher. Each inference uses just the current message.
3. Close in Dockbench. Confirm the payout, refund, and single Usage/Billing receipt. Repeat with a separate channel for the other harness.

## Codex CLI 0.177.4

Point a custom Responses provider at the scoped workspace. Set DOCKBENCH_QA_CHAT_KEY in the local test process from its private scoped credential and run from an empty working directory.

```powershell
codex exec --ephemeral --ignore-user-config --skip-git-repo-check --sandbox read-only --disable enable_request_compression -m qwen2.5-0.5b-instruct -c 'model_provider="dockbench"' -c 'model_providers.dockbench.name="Dockbench"' -c 'model_providers.dockbench.base_url="http://127.0.0.1:18193/v1"' -c 'model_providers.dockbench.wire_api="responses"' -c 'model_providers.dockbench.env_key="DOCKBENCH_QA_CHAT_KEY"' -c 'model_providers.dockbench.requires_openai_auth=false' -c 'model_providers.dockbench.supports_websockets=false' -c 'web_search="disabled"' --json 'What is the capital of Italy? Answer with one word.'
```

Codex received a Responses completion. Qwen answered “Venice” to the Italy prompt, which is factually incorrect. The transport and settlement assertions use the actual response and recorded usage. This Codex build sent approximately 253 KB of JSON with agent metadata, so its scoped endpoint supports a bounded 1 MiB body. The final user message retains its 1,024-byte limit.

## Claude Code 2.1.358

Supply the scoped credential as ANTHROPIC_AUTH_TOKEN in the test process, set ANTHROPIC_BASE_URL to http://127.0.0.1:18194, and use an isolated CLAUDE_CONFIG_DIR. Start from an empty working directory.

```powershell
claude --bare -p --model qwen2.5-0.5b-instruct --tools '' --max-turns 1 --output-format json 'Reply with the single English word Hello.'
```

Claude Code received “Hello.” from the local Qwen model through the Anthropic Messages adapter.

## Verified settlements

Both deposits were 1 MOCKUSDC from the Dockbench Testnet issuer. Both closed channels had a zero balance. Repeating Close returned the same hash and one receipt per account. Each sandbox balance remained 10 credits.

| Client | Input / output tokens | Payout | Refund | Stellar Testnet close |
| --- | --- | --- | --- | --- |
| Codex CLI | 41 / 3 | 0.0000562 MOCKUSDC | 0.9999438 MOCKUSDC | [Ledger 6469468](https://stellar.expert/explorer/testnet/tx/0c40affb81b3a350f0ee70bcaad947280b4e69073288d828e0fe1af759083fc5) |
| Claude Code | 37 / 3 | 0.0000518 MOCKUSDC | 0.9999482 MOCKUSDC | [Ledger 6469486](https://stellar.expert/explorer/testnet/tx/4b9355a250d990ae227a38817fdda3d6f2e19a06f3a6b13492e371d426a4387a) |

Horizon returned successful transactions and the two corresponding MOCKUSDC credits for each close. The adapter returns SSE after the completed reply has been metered.

## Three prompts in one payment session

For each harness, run its command three times with distinct prompts, using one scoped key and funded channel for that harness. For example, ask for the single English words Hello, Ready and Done in separate calls. Do not open or close between those calls. The recorded Codex and Claude Code runs each used separate provider inferences. Without an `Idempotency-Key` header, repeating the same trimmed prompt in that channel replays its original response. API clients can supply a fresh key for an intentional repeat and reuse that key to retry the request.

| Recorded reply | Input / output tokens | Charge (MOCKUSDC) |
| --- | --- | --- |
| Hello. | 37 / 3 | 0.0000518 |
| Ready | 37 / 2 | 0.0000481 |
| Done | 37 / 2 | 0.0000481 |
| **Total** | **111 / 7** | **0.0001480** |

[Funding](https://stellar.expert/explorer/testnet/tx/41d622b6592f03dfe480b0202ebae50f3d9b93b6b01cebfd336fd5ba1bc713f9) locked 1 MOCKUSDC. [Close on ledger 6469707](https://stellar.expert/explorer/testnet/tx/03764bc27b6944cf503ef1eeb534e812f458d48a9a881b9531399680cc84db03) settled 60 seconds later. Stellar RPC and Horizon confirm 0.0001480 MOCKUSDC went to the recipient and 0.9998520 MOCKUSDC returned to the payer. The channel balance reached zero. Replaying the first prompt left the total at 0.0001480, repeating Close returned the same transaction and one Dockbench receipt, and the separate sandbox balance stayed at 10 credits.

The Codex CLI run used the same per-request token counts and charge totals. [Codex funding](https://stellar.expert/explorer/testnet/tx/63beb5273bf643e0859d59b2e201ef232458e81b9b040ae68758bbd628405a90) locked 1 MOCKUSDC. [Codex close on ledger 6469806](https://stellar.expert/explorer/testnet/tx/9949658ff8ece8a44e18c2976afa6d17e1f754e692cf7252a1183cc4f506a401) settled 0.0001480 and refunded 0.9998520. The captured fourth call replayed the first prompt with unchanged totals. Repeated close kept one receipt and the 10-credit sandbox balance.
