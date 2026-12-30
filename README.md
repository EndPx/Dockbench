# Dockbench

Dockbench is a workspace for developers who run AI agents, short-lived services, and container jobs. AI Router meters model tokens. Container Hosting meters the time an HTTP container is ready to serve requests. Each service uses a separate Stellar MPP payment channel. When the channel closes, the provider receives the usage charge and the funding wallet gets the unused reserve back.

**Stellar Hacks: Full Orbit. Payments use Dockbench-issued MOCKUSDC on Stellar Testnet.**

- [Live Dockbench](https://dockbench.endpx.workers.dev/)
- [Container Hosting](https://dockbench.endpx.workers.dev/dashboard/apps) and [AI Chat](https://dockbench.endpx.workers.dev/dashboard/chat)
- [DoraHacks submission draft](docs/stellar-judge/DORAHACKS.md)
- [Receipt replay with public Testnet data](docs/stellar-judge/RUN.md#verify-the-recorded-run)

## Try the live demo

Sign in with Privy. In **Faucet**, activate your Stellar wallet, approve the MOCKUSDC trustline, and claim the Testnet grant.

### Deploy a public image

1. Open **Apps** and paste the image reference below into **Public registry image**.
2. Select **Prepare channel**. Review the reserve and approve the Testnet transactions.
3. Select **Deploy image**, then **Open container preview**. Dockbench reads port `8080/tcp` from this image's metadata.
4. Select **Stop and settle**. Open **View Testnet settlement** to compare the payout and refund with the receipt.

```text
docker.io/jmalloc/echo-server@sha256:570755f0da89771405f3e1012f7bcca1f7ee8797d6e53ba09f7c8754da65a5a4
```

The hosting pilot charges **1 MOCKUSDC per 24 hours**, prorated by whole running seconds after the preview is ready. The runtime limit is **30 minutes**, the reserve cap is **0.03 MOCKUSDC**, and at most **0.0208333 MOCKUSDC** of that reserve pays for runtime. The wallet reviews Testnet XLM network fees separately. The runtime accepts public Linux amd64 images within its [sandbox limits](docs/CONTAINER-HOSTING-MPP.md).

### Run a metered AI request

1. Open **Chat**, choose **Qwen Coder**, and use **Prepare channel** to fund an AI channel.
2. Send a prompt. Check the model, input tokens, output tokens, and charge in **Usage**.
3. Select **Close and settle**. Open the receipt to verify the provider payout and the refund.

For clients that call the OpenAI-compatible API, open **AI Quick Start** in the dashboard. The browser and API runs below both used Stellar Testnet settlement.

## Verified production receipts

Amounts are in MOCKUSDC. Each link opens a confirmed Stellar Testnet transaction.

| Flow | Metered use | Payout | Refund | Receipt |
| --- | --- | ---: | ---: | --- |
| Container Hosting | 71 running seconds | 0.0008217 | 0.0291783 | [Ledger 6523018](https://stellar.expert/explorer/testnet/tx/5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f) |
| Qwen Coder in Chat | 45 input tokens, 3 output tokens | 0.0000606 | 0.9991059 | [Ledger 6515862](https://stellar.expert/explorer/testnet/tx/96505f5b7640ed203d405842fac641110adf3a6edbff945e91200e2ae5549fb5) |
| Qwen Coder through the API | 45 input tokens, 3 output tokens | 0.0000606 | 0.9991665 | [Ledger 6515485](https://stellar.expert/explorer/testnet/tx/6c8a9c06f1388727fd7f6965e388d4f1669ffc9f0bf2a936796ced58ed06b12e) |

The hosting test stopped the container from Apps after 71 seconds. CI checks the 1,800-second limit and pricing at that boundary. The per-run receipt shows the actual usage. [Hosting source revision](https://github.com/EndPx/Dockbench/commit/37d65502169c1e1b346f13359441b03ea4048950) · [Cloud verification](https://github.com/EndPx/Dockbench/actions/runs/52760648171)

For a read-only check, open the transaction links or [run the recorded AI receipt verifier](docs/stellar-judge/RUN.md#verify-the-recorded-run). The verifier uses the public Stellar Testnet RPC.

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
