# Settle and Verify

Close the service channel to settle the metered charge. The provider receives the payout, and the funding wallet receives the unused reserve. Hosting and AI Router each have their own channel and receipt.

## Recorded production runs

Amounts are in MOCKUSDC. Open a receipt to compare the dashboard amounts with the Stellar Testnet transfers.

| Service | Metered usage | Payout | Refund | Receipt |
| --- | --- | ---: | ---: | --- |
| Container Hosting | 71 seconds | 0.0008217 | 0.0291783 | [Ledger 6523018](https://stellar.expert/explorer/testnet/tx/5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f) |
| AI Router in Chat | 45 input and 3 output tokens | 0.0000606 | 0.9991059 | [Ledger 6515862](https://stellar.expert/explorer/testnet/tx/96505f5b7640ed203d405842fac641110adf3a6edbff945e91200e2ae5549fb5) |
| AI Router API | 45 input and 3 output tokens | 0.0000606 | 0.9991665 | [Ledger 6515485](https://stellar.expert/explorer/testnet/tx/6c8a9c06f1388727fd7f6965e388d4f1669ffc9f0bf2a936796ced58ed06b12e) |

[Read-only judge walkthrough](https://github.com/EndPx/Dockbench/blob/main/docs/stellar-judge/DORAHACKS.md#judge-walkthrough)
