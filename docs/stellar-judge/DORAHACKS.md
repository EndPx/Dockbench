# DoraHacks draft | Dockbench Pay per Token

**Summary**  
Dockbench meters actual AI input and output tokens, then settles through Stellar MPP. A developer or agent funds one channel, uses it for several model requests, and closes once. Usage and Billing reconcile the merchant payout and payer refund to a receipt.

**Network and asset**  
Stellar Testnet. Dockbench-issued MOCKUSDC, issuer `GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI`.

**Primary example**  
Codex CLI channel `CCNLVNH4F6BB42WCKMWVJZJ32UBMDUT3JOG55CXHKL3DXEQ6IQPLBXS6`. Three requests settled 0.0001480 MOCKUSDC, with 0.9998520 refunded. [Codex close](https://stellar.expert/explorer/testnet/tx/9949658ff8ece8a44e18c2976afa6d17e1f754e692cf7252a1183cc4f506a401)

**Supporting examples**  
[Browser close](https://stellar.expert/explorer/testnet/tx/3438f53d83530f981a9293a75d8ea8166a7b035fee99ae99f9eea372fdda6ec9) and [Claude Code close](https://stellar.expert/explorer/testnet/tx/03764bc27b6944cf503ef1eeb534e812f458d48a9a881b9531399680cc84db03).

**Source and run instructions**  
Pending owner-approved public repository URL. Supply the snapshot README and the Testnet replay commands. MIT applies to EndPx-owned code. Demo URL and optional video remain pending owner decision.

## 90-second judge walkthrough

- 0–25s. Open the browser evidence first. Show the original browser run's input/output token counts, exact charge and close receipt. Explain that the recorded browser flow streamed text and reconciled in Usage and Billing.
- 25–55s. Switch to Codex CLI. Show the three request charges and cumulative voucher totals under one channel, then follow the close to Stellar Explorer.
- 55–75s. Switch to Claude Code. Show the Messages adapter on a separate funded channel and the matching token/charge totals. Explain that independent requests use the final message only.
- 75–90s. Show payout plus refund equal to 1 MOCKUSDC and the single settlement receipt per run. Point reviewers to the README verifier for a signer-free check.

## Submission gates

- The coordinator's Rules and Ideas notes record **30 December 2026 at 03:00 WIB** (29 December at 20:00 UTC) and evaluation of work during the submission period. The local checklist calls for public source, README with run/test instructions or a live link, and a Stellar Testnet/Mainnet deployment evidenced by a contract ID or transaction hash. Video is optional per those notes. [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) | [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas)
- The evidence supports the Stellar agent-payment use case. The portal returned HTTP 405 on direct access during this pass. Sponsor-specific prize or eligibility terms, baseline reuse eligibility and exact form fields remain open for confirmation.
- Public repository destination, approved source/history and asset clearance, external demo deployment, and submission await the coordinated owner release.
