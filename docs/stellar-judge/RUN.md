# Dockbench Pay per Token

**Stellar Hacks: Full Orbit · Stellar Testnet · Recorded browser demo**

Dockbench turns measured model usage into a Stellar MPP voucher. One channel close pays the merchant and refunds the payer. Both transfers reconcile to the same Dockbench usage entry.

## Verify the recorded run

Use **Node.js 24.18.0** and **pnpm 10.21.0** from a clean extraction. From the source root:

```sh
pnpm --dir frontend install --frozen-lockfile
node frontend/stellar-verify.mjs docs/stellar-judge/mockusdc-receipt.json docs/stellar-judge/mockusdc-journal.json
```

The verifier checks funding, close, payout and refund against the recorded Go journal fields using public Stellar Testnet RPC. It expects `SUCCESS` at ledger **6468171**, **39 input tokens**, **252 output tokens**, **9,753** base units paid, and **9,990,247** refunded in Dockbench-issued **MOCKUSDC** with 7 decimals. Replay needs Internet access and uses no model download, database, API key, signer or new transaction. [Close receipt](https://stellar.expert/explorer/testnet/tx/3438f53d83530f981a9293a75d8ea8166a7b035fee99ae99f9eea372fdda6ec9)

Open the [recorded evidence browser](replay.html) via the loopback server in the [snapshot README](../../README.md). The separately held Chrome frames show streaming and the final Billing receipt with a 10-credit sandbox balance.

## Reproduce a new Testnet session

This optional path opens a fresh Testnet channel and submits transactions. The recorded replay above is the judge path that uses no signer. Use a fresh private directory with access limited to the current account. Fresh model output and final usage can vary.

1. Use **Go 1.27.0** and the Node/pnpm versions above. Build the host binary from `backend` with `go build -o ../dockbench-demo .` (use `../dockbench-demo.exe` on Windows).
2. Start [llama.cpp build b13368](https://github.com/ggml-org/llama.cpp/releases/tag/b13368), commit `7b923e60a`, using the [Qwen2.5-0.5B-Instruct Q4_K_M GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/2ed9be962c95f7625f4963ff51ed472e4538187a/qwen2.5-0.5b-instruct-q4_k_m.gguf). Run `llama-server -m /path/to/qwen.gguf --host 127.0.0.1 --port 18181`. The recorded GGUF SHA-256 was `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`.
3. Build the [one-way-channel contract at 25dea1b](https://github.com/stellar-experimental/one-way-channel/commit/25dea1b303495a7a4184af7605bbb7671ff08da6) with Rust **1.99.0**, target `wasm32v1-none`, and `cargo build --locked --release --target wasm32v1-none -p channel`. The reported WASM SHA-256 on the recorded build was `4fbc88cfe9c5d8cdcaddbb8984ac94d6d9a100fca47e85ef2f022b8064bcce5`.
4. From the source root, run `node frontend/stellar-demo-local.mjs /absolute/path/to/dockbench-demo /absolute/private/session-dir /absolute/path/to/channel.wasm --prepare` to initialize the payer and recipient trustlines for default USDC Testnet. Use Circle's official faucet with the public payer address printed by this command. Repeat with the same directory and `--serve`, then open `http://127.0.0.1:18183`. Circle funding was not available for the recorded run. The recorded fallback requires `DOCKBENCH_STELLAR_ASSET=MOCKUSDC` and the operator-held Testnet issuer file specified by `DOCKBENCH_STELLAR_MOCK_ISSUER_FILE`. Keys stay in a private directory and the bridge binds to loopback. [Circle Testnet Faucet](https://faucet.circle.com/)

The standalone runner is the minimal payment reproduction. The original workspace screenshots show streamed text and the authenticated Usage/Billing integration. For a full workspace, use the Dockbench development checkout with dedicated PostgreSQL and Redis services, not this scoped source export.

See the [DoraHacks draft and 90-second walkthrough](DORAHACKS.md).

## Provenance

Dockbench workspace baseline `294e90c`. The Full Orbit changes add the Stellar MPP channel, exact-token voucher, settlement reconciliation, and judge materials. The original browser flow is recorded at `3311689`. This candidate stages the AI payment entry points and their Go build dependencies, omitting the SumoPod materials and deployment assets. `LICENSE` contains the MIT terms for EndPx-owned Dockbench code in this snapshot. `NOTICE` records separate third-party terms and pending public clearance for separately held screenshots.

- [Stellar MPP SDK](https://github.com/stellar/stellar-mpp-sdk) **0.7.1** (MIT), [Stellar JS SDK](https://github.com/stellar/js-stellar-sdk) **16.4.1** (Apache-2.0), [mppx](https://github.com/wevm/mppx) **0.6.31** (MIT). JS dependency resolution is pinned by `frontend/pnpm-lock.yaml`. Go module versions and checksums are pinned by `backend/go.mod` and `backend/go.sum`.
- [Qwen GGUF model card and Apache-2.0 terms](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/2ed9be962c95f7625f4963ff51ed472e4538187a) · [llama.cpp license](https://github.com/ggml-org/llama.cpp/blob/7b923e60a/LICENSE) · [One-way-channel source](https://github.com/stellar-experimental/one-way-channel/tree/25dea1b303495a7a4184af7605bbb7671ff08da6). The model, runtime binaries and contract WASM are external prerequisites for a fresh session.
