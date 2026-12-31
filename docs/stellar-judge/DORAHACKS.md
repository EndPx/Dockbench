# Dockbench DoraHacks submission draft

[Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [Official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

## Project summary

Deploy containers and run AI with usage-based payments.

Dockbench is a workspace for developers who run short-lived HTTP services and AI workloads.

- **Container Hosting** runs public Linux amd64 images from Docker Hub, GHCR, or Quay. Dockbench detects the HTTP port for supported images and meters running seconds once the private preview is ready.
- **AI Router** runs models such as Qwen Coder and Granite in Chat or through the OpenAI-compatible API. Check input tokens, output tokens, and the charge in Usage.

Tempo and Stripe co-authored the Machine Payments Protocol (MPP), an open standard for programmatic payments. [Stripe announcement](https://stripe.com/blog/machine-payments-protocol)

Dockbench uses the MPP `session` intent on Stellar Testnet. Container Hosting and AI Router use separate payment channels funded with Dockbench-issued MOCKUSDC. Closing a channel pays the provider for metered usage and returns the unused reserve to the funding wallet. [Stellar MPP Session Guide](https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide)

- [Live demo](https://dockbench.endpx.workers.dev/)
- [Public GitHub repository](https://github.com/EndPx/Dockbench) and [run guide](../../README.md)
- [Dockbench Overview screenshot](../../frontend/public/assets/dockbench/workspace-dark.png)
- [MOCKUSDC issuer on Stellar Testnet](https://stellar.expert/explorer/testnet/account/GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI)

## Judge walkthrough

1. Open [Dockbench](https://dockbench.endpx.workers.dev/) and select **Try Dockbench**. Sign in with Privy.
2. Open **Faucet**, activate the Stellar Testnet wallet, and approve the MOCKUSDC trustline. Claim the Testnet grant.
3. In **Apps**, paste the image reference from the [Container Hosting walkthrough](../../README.md#deploy-a-public-image). Use **Prepare channel** and review the reserve before approving the Testnet transactions.
4. Select **Deploy image**. Once the container is ready, select **Open container preview**. Select **Stop and settle** when finished.
5. Open **View Testnet settlement** and compare the runtime charge, provider payout, and refund with the ledger transaction.
6. In **Chat**, choose **Qwen Coder** and prepare a separate AI channel. Send a prompt and check input and output token counts in **Usage**.
7. Return to **Chat** and select **Close and settle**. Open the AI receipt to verify the payout and refund. For the API workflow, use **AI Quick Start**.

The hosting pilot has a 30-minute runtime limit. The recorded live hosting test ran for 71 seconds and ended using **Stop and settle**. The [CI run](https://github.com/EndPx/Dockbench/actions/runs/52760648171) tests the 1,800-second boundary. [Hosting runtime release](https://github.com/EndPx/Dockbench/commit/37d65502169c1e1b346f13359441b03ea4048950)

## On-chain evidence

| Flow | Observed usage | Payout (MOCKUSDC) | Refund (MOCKUSDC) | Stellar Testnet transaction |
| --- | --- | ---: | ---: | --- |
| Container Hosting | Automatic port 8080, HTTP preview, 71 running seconds | 0.0008217 | 0.0291783 | [Ledger 6523018](https://stellar.expert/explorer/testnet/tx/5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f) |
| AI Router in Chat | Qwen Coder, 45 input and 3 output tokens | 0.0000606 | 0.9991059 | [Ledger 6515862](https://stellar.expert/explorer/testnet/tx/96505f5b7640ed203d405842fac641110adf3a6edbff945e91200e2ae5549fb5) |
| AI Router API | Qwen Coder, 45 input and 3 output tokens | 0.0000606 | 0.9991665 | [Ledger 6515485](https://stellar.expert/explorer/testnet/tx/6c8a9c06f1388727fd7f6965e388d4f1669ffc9f0bf2a936796ced58ed06b12e) |

The [read-only receipt replay](RUN.md#verify-the-recorded-run) uses public RPC and verifies a separate recorded AI run.

## Submission requirements

DoraHacks shows the extended deadline as **2 January 2027 at 00:00 WIB**, which is **1 January at 17:00 UTC**. The official rules use the portal countdown. Judges assess work from the submission period and the repository at the deadline. [Event timeline](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [Official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

- Register on DoraHacks and submit a BUIDL before the deadline.
- Include a public source repository. The README should explain the product, the intended user, and how to run it.
- Include working Stellar Testnet or Mainnet evidence with contract IDs or transaction hashes.
- Include clear run instructions or a live demo link. A demo video is optional.

Check the [license](../../LICENSE) and [notices](../../NOTICE) against the files included in the entry. Review the Organizer Disclaimer and confirm the final portal fields before submission.

## Judging criteria

| Criterion | Points | Evidence in this entry |
| --- | ---: | --- |
| Working product | 30 | The live walkthrough reaches a preview, a model response, and confirmed Testnet settlements. |
| Innovation | 25 | The same MPP payment model supports token-metered AI and time-metered containers. Each service keeps its own payment channel. |
| Market fit | 25 | The intended users are developers who run intermittent AI and container jobs and need to verify the cost of each job. |
| Code quality | 20 | The repository contains the runtime, metering, consent, and receipt logic. The README links the source and cloud checks. |

The top ten eligible projects receive prizes. A tie goes to the project with the higher Working Product score. The rules publish no fixed score that guarantees a prize. [Judging and prizes](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [Official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)
