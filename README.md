# Dockbench

**Pay per token for AI and per second for containers.**

## Run a smoke test. Make sense of the response.

**Run a temporary HTTP service for a smoke test, then ask an AI model to help interpret the response.** Dockbench gives you a place to do both and a separate usage receipt for each job.

[Try Dockbench](https://dockbench.endpx.workers.dev/) · [Documentation](https://endpx.github.io/Dockbench/) · [Watch the narrated demo](https://youtu.be/SXyNZbswdVg) · [View evidence without an account](https://dockbench.endpx.workers.dev/#testnet-proof) · [Judge walkthrough and read-only verification](docs/stellar-judge/DORAHACKS.md#judge-walkthrough) · [DoraHacks BUIDL](https://dorahacks.io/build/57754)

### What you can do

- **Container Hosting.** Paste a public Linux amd64 image from Docker Hub, GHCR, or Quay. Dockbench detects the HTTP port for supported images and opens a private preview. Metering starts when the preview is ready. The pilot charges **1 MOCKUSDC per day**, prorated by the running second, for runs of up to **30 minutes**.
- Use **AI Router** to call AI models from Chat or an OpenAI-compatible client. Usage shows the model, input tokens, output tokens, and charge.

### How payments work

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brands/stellar-white.png">
  <img src="docs/assets/brands/stellar-black.png" alt="Stellar" width="108">
</picture>

Tempo and Stripe co-authored the Machine Payments Protocol (MPP). Dockbench uses **Stellar MPP Session** for both services, with separate channels funded in **Dockbench-issued MOCKUSDC on Stellar Testnet**. When a channel closes, the provider gets the usage charge and the rest goes back to the funding wallet.

[Stripe announcement](https://stripe.com/blog/machine-payments-protocol) · [Stellar MPP Session Guide](https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide)

### Try it on Stellar Testnet

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brands/privy-white.svg">
  <img src="docs/assets/brands/privy-black.svg" alt="Privy" width="88">
</picture>

1. **Set up your Testnet wallet.** Sign in with Privy. In Faucet, activate your Stellar Testnet wallet, approve the MOCKUSDC trustline, and claim test funds.

#### Container Hosting

1. **Prepare channel.** In Apps, enter a public image and approve the reserve for the Hosting channel.
2. **Deploy image.** Open the private preview. Dockbench meters running seconds from HTTP readiness.
3. **Stop and settle.** Stop the container and open its Stellar Testnet settlement receipt.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/assets/dockbench/hosting-dark.png">
  <img src="frontend/public/assets/dockbench/hosting-light.png" alt="Dockbench Apps showing automatic HTTP port detection and a confirmed Stellar Testnet settlement">
</picture>

#### AI Router

1. **Prepare channel.** Choose a model and approve the reserve for the separate AI channel.
2. **Send a prompt.** Use Chat or an OpenAI-compatible client. Dockbench meters input and output tokens.
3. **Close and settle.** Close the AI channel and open its Stellar Testnet settlement receipt.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/assets/dockbench/models-dark.png">
  <img src="frontend/public/assets/dockbench/models-light.png" alt="Dockbench AI Models catalog showing Granite, Qwen Coder, context lengths, and token prices">
</picture>

**Verify the settlement.** Each channel settles separately. The provider receives the usage charge, and the unused reserve returns to the funding wallet.

[See the workflow on the landing page](https://dockbench.endpx.workers.dev/#how-it-works)

[Follow the detailed live walkthrough](#try-the-live-demo)

### Verify the settlement

In a recorded Hosting run, **71 billable seconds** cost **0.0008217 MOCKUSDC** and the wallet got **0.0291783 MOCKUSDC** back.

#### Verified production receipts

Amounts are in MOCKUSDC. Each link opens a confirmed Stellar Testnet transaction.

| Flow | Metered use | Payout | Refund | Receipt |
| --- | --- | ---: | ---: | --- |
| Container Hosting | 71 running seconds | 0.0008217 | 0.0291783 | [Ledger 6523018](https://stellar.expert/explorer/testnet/tx/5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f) |
| Qwen Coder in Chat | 45 input tokens, 3 output tokens | 0.0000606 | 0.9991059 | [Ledger 6515862](https://stellar.expert/explorer/testnet/tx/96505f5b7640ed203d405842fac641110adf3a6edbff945e91200e2ae5549fb5) |
| Qwen Coder through the API | 45 input tokens, 3 output tokens | 0.0000606 | 0.9991665 | [Ledger 6515485](https://stellar.expert/explorer/testnet/tx/6c8a9c06f1388727fd7f6965e388d4f1669ffc9f0bf2a936796ced58ed06b12e) |

The hosting test stopped the container from Apps after 71 seconds. CI checks the 1,800-second limit and pricing at that boundary. The per-run receipt shows the actual usage. [Hosting source revision](https://github.com/EndPx/Dockbench/commit/37d65502169c1e1b346f13359441b03ea4048950) · [Cloud verification](https://github.com/EndPx/Dockbench/actions/runs/52760648171)

#### Verify a recorded run

[View evidence without an account](https://dockbench.endpx.workers.dev/#testnet-proof) for the Hosting, Chat and API settlements. [Open the recorded AI replay](https://dockbench.endpx.workers.dev/assets/dockbench/evidence/replay.html) to inspect separate Browser Workspace, Codex CLI and Claude Code runs. For command-line verification against public Testnet data, follow the [replay guide](docs/stellar-judge/RUN.md#verify-the-recorded-run).

### Built with

The Go backend uses PostgreSQL and Redis. Hosting runs on Docker with gVisor, and the React dashboard uses Privy for sign-in.

![Dockbench Overview with the Stellar wallet, AI usage, and Container Hosting](frontend/public/assets/dockbench/workspace-dark.png)

## Try the live demo

1. Open [Dockbench](https://dockbench.endpx.workers.dev/) and select **Try Dockbench** to sign in with Privy.
2. In **Faucet**, activate your Stellar Testnet wallet. Approve the MOCKUSDC trustline and claim the Testnet grant.

### Deploy a public image

1. Open **Apps** and paste the image reference below into **Public registry image**.
2. If **Check session** appears, select it. Select **Prepare channel**, review the reserve, and approve the Testnet transactions.
3. Select **Deploy image**. When the container is ready, select **Open container preview**. Dockbench reads port `8080/tcp` from this image's metadata.
4. Select **Stop and settle**. Open **View Testnet settlement** to verify the provider payout and the refund.

```text
docker.io/jmalloc/echo-server@sha256:570755f0da89771405f3e1012f7bcca1f7ee8797d6e53ba09f7c8754da65a5a4
```

The hosting pilot charges **1 MOCKUSDC per 24 hours**, prorated by whole seconds after the preview is ready. The runtime limit is **30 minutes**, so the maximum runtime charge is **0.0208333 MOCKUSDC**. Open a reserve between **0.0208333 and 0.03 MOCKUSDC** for this pilot. The wallet shows Testnet XLM network fees separately. [Image and runtime limits](docs/CONTAINER-HOSTING-MPP.md)

### Run a metered AI request

1. Open **Chat** and choose **Qwen Coder**. Select **Check session** if prompted, then **Prepare channel** to fund an AI channel.
2. Send a prompt and open **Usage** to check the model, token counts, and charge.
3. Return to **Chat** and select **Close and settle**. Open the receipt to verify the payout and refund.

For the API workflow, open **AI Quick Start** in the dashboard. The public API uses a Dockbench API key and the linked Privy token. The browser Chat and API examples in the [receipts table](#verified-production-receipts) both settled on Stellar Testnet. [API contract](docs/API-CONTRACT.md#ai-inference)

## How to run locally

Use Go 1.27 or later, Node.js 22.12 or later, pnpm 10.12.4, and Docker Compose. From the repository root, start the local database and Redis services.

```sh
docker compose up -d postgres redis
docker compose ps
```

When both services report healthy, start the backend in one terminal. The credentials below are for the loopback Docker Compose setup.

```powershell
cd backend
$env:DATABASE_URL = 'postgres://dockbench:dockbench@127.0.0.1:55432/dockbench?sslmode=disable'
$env:REDIS_URL = 'redis://127.0.0.1:56379/0'
go run .
```

Start the frontend in another terminal at the repository root.

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm run dev
```

Open [the local workspace](http://127.0.0.1:4173). Vite forwards API calls to `127.0.0.1:8090`. See [example environment variables](.env.example) and [the API contract](docs/API-CONTRACT.md). Use the live walkthrough above to try the production Privy, Stellar, and hosting services.

## Source and verification

- The [hosting meter and runtime](backend/hosting_runtime.go) track ready and stop times. [Hosting payment handling](backend/hosting_payment.go) turns verified runtime into the charge.
- The [Stellar workspace](backend/stellar_workspace.go) stores channel state and receipts. The [Stellar runner](frontend/stellar-demo.mjs) prepares vouchers and reconciles the confirmed payout and refund.

Run `go test ./...` in `backend` and `pnpm run build` in `frontend`. The [license](LICENSE) and [third-party notices](NOTICE) describe the scope of the submission source and dependencies.
