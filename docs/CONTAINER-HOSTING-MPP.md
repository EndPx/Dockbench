# Container Hosting with Stellar MPP

Dockbench Apps runs HTTP images on InstaBox using Docker with the gVisor runtime. Each workload is bound to its own Testnet payment channel and Dockbench account. Chat uses a separate channel and journal.

## Demo

1. Sign in with Privy, open **Apps**, and enter a public image reference such as `docker.io/traefik/whoami:v1.11.0`. Dockbench uses a single exposed TCP port or the image's `HTTP_PORT` when that value identifies one of its exposed TCP ports. Apps detects the internal port automatically. If detection fails, use a compatible image. Use **Recover unused deposit** to close a funded channel without a billable run. Dockbench assigns the preview URL.
2. Prepare the Stellar Testnet channel and approve the displayed transactions. Select **Deploy image**, then open the signed preview once the container is running.
3. Stop and settle, or let the container's internal timeout stop it and then settle. Use **Usage** to compare the integer running seconds, payout, refund and explorer receipt.

New containers use a rate of 1 MOCKUSDC per 24 hours, prorated by whole running seconds and rounded down to the nearest base unit. The free-host pilot exits after at most 30 minutes. Its maximum charge at this rate is 0.0208333 MOCKUSDC. Charging starts only after the HTTP readiness probe succeeds, and stops at the Docker termination timestamp. A failed start never creates a voucher. A funded session with no billable usage uses the existing owner-approved full refund flow. The reserve must cover the full runtime and is capped at 0.03 MOCKUSDC. Testnet network fees are shown separately during consent.

## Boundaries

The paid registry path accepts public Linux amd64 images from Docker Hub, GHCR, and Quay. Dockbench resolves tags to SHA-256 manifest digests, enforces a 128 MiB image budget, and rejects images that declare volumes. The worker has one slot. Its control listener is private and authenticated. The workload has no external network or published container ports, runs as an unprivileged user with a read-only filesystem and bounded memory, CPU and processes, and may be previewed only with a signed link on the dedicated preview origin. The payment pilot has a separate database and journal from AI. Both paths use the same verified Stellar channel contract and compare settlement against the Testnet transfers. Retry preserves the runtime record and the original voucher.

To pause admission, leave the pilot, worker and journal available for owners to close or recover existing funded sessions. Disable new admissions at the gateway before decommissioning a release. Verify there are no unresolved approvals or channels before removing pilot state.
