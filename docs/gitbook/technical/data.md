# Onchain and Offchain Data

| Location | Record | What it establishes |
| --- | --- | --- |
| Stellar Testnet | Channel funding and close transactions, MOCKUSDC transfers | The confirmed reserve, provider payout, and wallet refund |
| App database | User identities and deployment records | Who owns a deployment and its application status |
| AI database profile | Per-inference usage and receipts | Which model ran, token counts, and the recorded charge |
| Hosting database profile and runtime journal | Channel binding, readiness and stop times, settlement receipts | Which workload ran and the billable duration |
| Faucet database profile | Testnet grant claim record | The grant outcome associated with the wallet |

The dashboard uses application records for usage and history. Confirmed ledger transactions are authoritative for token movements. When reviewing a receipt, compare the explorer transfers against the amounts displayed in Dockbench. [Database profiles](https://github.com/EndPx/Dockbench/blob/main/docs/DB-PROFILES.md)
