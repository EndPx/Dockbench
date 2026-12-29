# Container Hosting with Stellar MPP

The Dockbench Apps canary runs one preloaded HTTP image on InstaBox, using Docker with the gVisor runtime. Each workload is bound to its own Testnet payment channel and Dockbench account. Chat uses a separate channel and journal.

## Demo

1. Sign in with the approved Privy account. Open **Apps** and review the fixed image, rate, maximum runtime, and reserve.
2. Prepare the Stellar Testnet channel and approve the displayed transactions. Then start the container and open its signed preview.
3. Stop and settle, or let the container's internal timeout stop it and then settle. Use **Usage** to compare the integer running seconds, payout, refund and explorer receipt.

The rate is 1,000 base units of MOCKUSDC per whole running second. The process exits after at most 45 seconds. Charging starts only after the HTTP readiness probe succeeds, and stops at the Docker termination timestamp. A failed start never creates a voucher. A funded session with no billable usage uses the existing owner-approved full refund flow. The reserve cap is 0.01 MOCKUSDC plus the testnet network fees shown during consent.

## Boundaries

The worker accepts one known image digest and a single slot. Its control listener is private and authenticated. The workload has no external network or published container ports, runs as an unprivileged user with a read-only filesystem and bounded memory, CPU and processes, and may be previewed only with a signed link on the dedicated preview origin. The payment pilot has a separate database and journal from AI. Both paths use the same verified Stellar channel contract and compare settlement against the Testnet transfers. Retry preserves the runtime record and the original voucher.

To pause admission, leave the pilot, worker and journal available for owners to close or recover existing funded sessions. Disable new admissions at the gateway before decommissioning a release. Verify there are no unresolved approvals or channels before removing pilot state.
