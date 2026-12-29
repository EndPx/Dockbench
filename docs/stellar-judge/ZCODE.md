# ZCode chat paid with MOCKUSDC

Item 100 uses the Dockbench Testnet issuer and SAC from the recorded MockUSDC browser candidate. The scoped OpenAI Chat Completions endpoint is enabled only for a loopback workspace configured with `MOCKUSDC` and a `DOCKBENCH_STELLAR_CHAT_KEY` of at least 32 characters. Keep the runtime key outside the repository. The key resolves to the configured demo email and its one session.

## Run

1. Start the isolated workspace and Qwen as in the [Testnet run guide](../STELLAR-FULL-ORBIT.md#item-99--mockusdc-testnet). Use a separate session directory, set `DOCKBENCH_API_ADDR=127.0.0.1:18192`, set `DOCKBENCH_STELLAR_ASSET=MOCKUSDC`, and configure the private Testnet issuer file and a fresh demo email. Open **Chat → Stellar MPP Session → Open and fund Testnet session** and wait for confirmation.
2. Use ZCode CLI **0.17.1** from runtime distribution **3.17.2**. Launch it with an isolated user directory, `ZCODE_DATA_BASE_DIR`, `ZCODE_STORAGE_DIR`, `ZCODE_SESSION_DB_PATH`, `ZCODE_LOG_DIR`, and a blank working directory. Point `ZCODE_PERSONAL_PROVIDER_CONFIG_FILE` to a private temporary provider JSON. Keep this file and its plaintext scoped key out of Git. [Upstream config guide](https://github.com/zai-org/zcode/blob/main/apps/zcode-cli/docs/usage/03-config.md)

```json
{
  "schemaVersion": 1,
  "config": {
    "providerConfigRules": {
      "providerRules": [{
        "providerId": "dockbench-local",
        "providerName": "Dockbench Testnet",
        "config": {
          "group": "standard-personal",
          "access": { "type": "api-key", "apiKey": "REPLACE_WITH_SCOPED_TEST_KEY" },
          "api": { "type": "openai-chat-completions", "baseUrl": "http://127.0.0.1:18192/v1" },
          "personalModelIds": ["qwen2.5-0.5b-instruct"]
        }
      }]
    },
    "modelConfigRules": { "providerModelRules": [], "manualProviderModelRules": [] },
    "defaultModelSelection": { "providerId": "dockbench-local", "modelId": "qwen2.5-0.5b-instruct" }
  }
}
```

3. In that environment run:

```sh
zcode --mode plan --workflow-mode disabled --toolsearch-mode off --no-color --json -p "Name the capital of Japan in one word."
```

4. Reload Dockbench Chat, select **Close and settle session**, and check **Usage** and **Billing** after reload. Keep the sanitized receipt and then stop the dedicated workspace and remove the temporary key and ZCode profile.

The adapter supports one plain-text user prompt up to 1024 bytes. It deliberately projects only the final user message to Qwen and excludes ZCode's agent system prompt and tool catalog. The provider reports usage for the actual payload. The adapter returns the real reply as Chat Completions SSE only after the Go journal and MPP voucher agree. Identical retries before close read the saved result. A different prompt or a completed channel is rejected. Sandbox credits belong to a separate ledger.

## Recorded result · 27 December 2026

ZCode CLI 0.17.1 returned `Tokyo` and reported provider usage of **38 input tokens and 3 output tokens**. The identical CLI retry displayed the saved result. The runner recorded one inference and voucher at **529 base units**. An invalid bearer received HTTP 401. Chrome closed the session, reloaded Billing, found one receipt, and showed the same **10 sandbox credits**. A separate account received HTTP 403 and had no settlement history.

| Evidence | Result |
| --- | --- |
| Channel | `CCU6ILUDCOX6N4PN3E4DET5TLVCGQCNJPXDP2XXVPMH2PPZGWCVRWE6S` |
| Fund | [9b39fe58…](https://stellar.expert/explorer/testnet/tx/9b39fe58ad96312b614c55a1ad0c63a56f1423a0a3cdc79276985d2bcd8665ef), 10,000,000 base units |
| Close | [c590fb67…](https://stellar.expert/explorer/testnet/tx/c590fb67fe9111ece3314cf1713bf1a1951c821acb9383d00386c28848effdd0), ledger 6468751 |
| Payout and refund | 529 and 9,999,471 base units of Dockbench-issued MOCKUSDC |
| Channel balance | 0 |

The verifier matched the XLM-fee-funded Testnet account's token transfers to the actual MOCKUSDC SAC, including both transfer destinations. Run `node frontend/stellar-verify.mjs docs/stellar-judge/zcode-receipt.json docs/stellar-judge/zcode-journal.json` for read-only replay. Billing screenshot (review evidence)

The dedicated test server on port 18192 was stopped after verification. Its temporary ZCode profile and scoped key were removed. The existing item 99 workspace on port 18191 remained healthy.
