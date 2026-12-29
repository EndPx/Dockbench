# Dockbench

Dockbench is a workspace for AI inference and container deployments. Its Stellar Testnet payment option meters AI usage by token and settles a channel on-chain, with the unused deposit returned to the funding wallet.

**Stellar Hacks: Full Orbit ? Stellar Testnet ? MOCKUSDC**

- [Live Dockbench dashboard](https://dockbench.endpx.workers.dev/dashboard)
- [Judge walkthrough and implementation notes](docs/STELLAR-FULL-ORBIT.md)
- [Clean run and receipt replay](docs/stellar-judge/RUN.md)
- [License](LICENSE) and [third-party notices](NOTICE)

## Stellar Testnet payment flow

1. Sign in with Privy and select **Stellar Testnet** in Chat on an environment with Stellar payments enabled.
2. Review the quoted reservation, token prices, wallet, and network fee. Approve each transaction with your linked Stellar wallet.
3. Send a message. Dockbench measures the actual input and output tokens and records the payment receipt.
4. Close the channel to settle the amount owed and receive the unused deposit. An unused channel follows the contract's owner refund flow when the refund ledger is reached.
5. Open **Usage** to review the settlement and its Stellar Explorer link.

### Verified Testnet evidence

| Test | Payout | Refund | Receipt |
| --- | ---: | ---: | --- |
| Account A, 41 input and 31 output tokens | 0.0001598 MOCKUSDC | 0.9997207 MOCKUSDC | [Paid settlement](https://stellar.expert/explorer/testnet/tx/b70c083dfe92dfad3a8f91d3aa1c71e2679b3cb60f7660a6ece6ef189a8a0eeb) |
| Account B, 42 input and 26 output tokens | 0.0001424 MOCKUSDC | 0.9997015 MOCKUSDC | [Paid settlement](https://stellar.expert/explorer/testnet/tx/0f29bda7be3cd49130fb622de610748b140e21f94ce03a8942891be6ff3f5ff5) |
| Account A, unused second channel | 0 MOCKUSDC | 0.9997207 MOCKUSDC | [Full refund](https://stellar.expert/explorer/testnet/tx/fdf0ac0fb1c97238ec1445a42a179f8198ec10662fd6756cfa7d927085eaa2eb) |

Each account saw its own receipts. Replaying a completed request returned the same result and receipt without creating another debit. Account A opened its second channel from its remaining Testnet balance.

The current public source includes the Stellar integration. The public dashboard still uses credit billing while the production Stellar routes are staged.

## Run locally

Requirements: Go 1.27 or later, Node.js 22.12 or later, pnpm, PostgreSQL, and Redis. Use a dedicated local database and Redis instance. The API runs PostgreSQL migrations at startup.

From the repository root, open two terminals. In the first one, start the backend. Adjust the example credentials and ports to match your local services.

```powershell
cd backend
$env:DATABASE_URL = 'postgres://dockbench:dockbench@127.0.0.1:55432/dockbench?sslmode=disable'
$env:REDIS_URL = 'redis://127.0.0.1:56379/0'
go run .
```

In the second terminal, start the frontend.

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm run dev
```

Open [Dockbench locally](http://127.0.0.1:4173). Vite forwards API calls to the backend on port 8090. For example environment values, see [.env.example](.env.example).

| Backend settings | Purpose |
| --- | --- |
| `DATABASE_URL` and `REDIS_URL` | PostgreSQL and Redis connections |
| `AI_API_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` | Configure an OpenAI-compatible provider for live inference. Leave them unset for demo mode. |
| `DOCKBENCH_DOCKER_CONTEXT` | Select the authorized Docker context for container deployments. |

If using the optional Supabase email code flow, enable email authentication and delivery in the appropriate Supabase project, include `{{ .Token }}` in its sign-in and signup templates, and set `DOCKBENCH_SUPABASE_EMAIL_OTP=1`. See the [Supabase email authentication guide](https://supabase.com/docs/guides/auth/auth-email-passwordless).

## Try the workspace

1. Register and sign in to the dashboard.
2. Top up sandbox credits in **Billing**.
3. Send a prompt in **Chat** and review the debit in **Usage**.
4. Open **Apps** to choose a Docker Compose template. **Pods** requires an authorized OCI runtime. See the [application template guide](docs/APP-TEMPLATES.md).
5. Sign out and back in to verify that your activity remains available.

For the Field Notes demo workload, build the Docker image in the same context configured for the backend.

```powershell
docker --context desktop-linux build --tag dockbench-field-notes:local ./demo
$env:DOCKBENCH_DOCKER_CONTEXT = 'desktop-linux'
```

Dockbench provides a preview to the deployment owner through the workspace origin. The demo workload does not publish a standalone host port.

## Verification and deployment

Run the Go tests from `backend` and the production frontend build from `frontend`.

```powershell
go test ./...
pnpm run build
```

For optional database integration tests, configure dedicated PostgreSQL and Redis instances, set `DOCKBENCH_INTEGRATION=1`, and run `go test -p 1 -count=1 -v ./...` from `backend`.

GitHub is the source of truth for releases. Deploy a selected GitHub commit to the authorized VPS, build from that checkout, and supply production credentials through the deployment environment. See the walkthrough for the Stellar configuration and receipt-verification procedure.
