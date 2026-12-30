# Dockbench DoraHacks submission draft

[Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [Official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

## Project summary

Dockbench helps developers who build AI agents and run short-lived services track the cost of each job. AI Router meters a model request by its actual input and output tokens. Container Hosting starts a public HTTP image, gives the developer a private preview, and meters ready runtime. Each service uses its own Stellar MPP channel. Closing a channel pays the provider and returns the unused reserve to the funding wallet. Review the charge in Dockbench and follow the receipt to Stellar Explorer.

**Live demo** · [Dockbench](https://dockbench.endpx.workers.dev/)

**Public source and run guide** · [EndPx/Dockbench](https://github.com/EndPx/Dockbench) · [README](../../README.md)

**Network** · Stellar Testnet. The payment asset is Dockbench-issued MOCKUSDC. [Issuer](https://stellar.expert/explorer/testnet/account/GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI)

## Judge walkthrough

1. Sign in with Privy. Use **Faucet** to activate the Stellar wallet and claim Testnet funds after approving the trustline.
2. Open **Apps**. Use the [image shown in the README](../../README.md#deploy-a-public-image), prepare the channel, and approve the Testnet transactions.
3. Select **Deploy image**. Open the preview once the container is ready.
4. Select **Stop and settle**. Open the receipt and verify the payout and refund in Stellar Explorer.
5. To try AI Router, open **Chat**, choose **Qwen Coder**, and fund a separate channel. Send a prompt, check token usage, and close that channel.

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
