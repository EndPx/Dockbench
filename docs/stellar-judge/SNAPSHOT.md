# Dockbench Pay per Token | Stellar Hacks Full Orbit

Local judge candidate, 27 December 2026. Implementation `98a9a66` builds on Dockbench workspace baseline `294e90c`. Full Orbit adds Stellar MPP funding, usage-based vouchers, settlement and reconciliation across the browser, Codex CLI and Claude Code.

## Review recorded runs

From the extracted source root, run `python -m http.server 18196 --bind 127.0.0.1` and open [the evidence browser](http://127.0.0.1:18196/docs/stellar-judge/replay.html). It displays recorded results from the three real Testnet runs. Each switch selects a separate channel. The original browser flow streamed a Qwen answer, calculated 39 input and 252 output tokens, then showed the close in Usage and Billing.

Install the pinned dependencies with Node.js 24.18.0 and pnpm 10.21.0. Verify each recorded transaction against public Stellar Testnet RPC:

```powershell
pnpm --dir frontend install --frozen-lockfile
foreach ($run in 'mockusdc', 'codex-multi', 'claude-multi') {
    node frontend/stellar-verify.mjs "docs/stellar-judge/$run-receipt.json" "docs/stellar-judge/$run-journal.json"
    if ($LASTEXITCODE -ne 0) { throw "Verification failed for $run" }
}
```

The verifier matches the Go journal to the opening deposit, contract events, payout and refund, including the issuer-specific asset and seven-decimal scale. The browser replay reads local JSON and the verifier uses read-only RPC calls. The token counts come from Dockbench's journal. Stellar records the payment amounts.

## Payment channel and request usage

Each CLI run funded its own channel once with 1 Dockbench-issued MOCKUSDC. Three independent inference requests used the same channel and scoped key for that run. Per-request usage was 37/3, 37/2 and 37/2 input/output tokens. With rates of 11 and 37 base units per token respectively, those cost 518, 481 and 481 base units. The cumulative vouchers were 518, 999 and 1,480. A single close paid 0.0001480 MOCKUSDC and refunded 0.9998520. An identical prompt retry returned the original response without increasing the total. Repeated close returned the same transaction and one Dockbench receipt. The 10-credit sandbox balance stayed separate.

Both adapters project only the final user message into each model request. The Codex adapter speaks Responses, and the Claude adapter speaks Messages. They deliver the completed response after metering and voucher recording. The original browser flow is a separate single-prompt streaming run.

## Build and reproduce

From the extracted root, run `go -C backend test ./...` and `go -C backend build -o ../dockbench-demo.exe .` with Go 1.27.0. For live Testnet reproduction use the [wallet and runtime setup](docs/stellar-judge/RUN.md#reproduce-a-new-testnet-session) and [workspace configuration and three-prompt CLI walkthrough](docs/stellar-judge/HARNESSES.md). The live workspace steps require the full Dockbench development checkout, isolated PostgreSQL and Redis, and privately provisioned Testnet credentials. The packaged replay is the review path and requires no credentials or new funding.

MIT covers EndPx-owned Dockbench code. See [NOTICE](NOTICE) for dependency attribution. The package retains the Go build closure and excludes screenshots, logos, SumoPod assets, dependency installs, private runtime data and full checkout history. See the [DoraHacks draft](docs/stellar-judge/DORAHACKS.md) for release gates.
