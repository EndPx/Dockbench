# Dockbench production PostgreSQL profiles

The app, Faucet, AI pilot, and Hosting pilot use separate database profiles. The app owns user identities, deployments, credits, and AI debit reservations. Faucet keeps its claim ledger and the legacy Testnet history that its authenticated routes can still read. AI keeps per-inference receipts in its pilot. Hosting keeps its independent owner binding, channel sessions, archive, and settlement receipts. Hosting runtime evidence remains in its per-run journal.

The profile script runs against one explicitly identified production database and port. It moves retired tables into a restricted schema only after confirming the remaining tables exist and no active foreign key points into the retired schema. Unexpected rows abort the transaction. The two pilot copies of the historical Faucet bootstrap receipt are retained privately in the retired schema. The canonical receipt stays in the Faucet database.

Run the script with `psql -X -v profile=<app|faucet|ai|hosting> -v apply=false -f deploy/retire-unused-postgres-tables.sql` first. The dry run exercises the DDL and rolls it back. Repeat with `apply=true` during rollout after backup and restore verification. Before purging retired tables, verify that they are empty or contain only the test fixture matched to the canonical Faucet receipt. Production removed all 34 retired tables with `DROP TABLE … RESTRICT` after the off-host restore rehearsal. The original archived schema remains recoverable from the private backup.

| Profile | Active tables |
| --- | ---: |
| App | 12 |
| Faucet | 5 |
| AI | 7 |
| Hosting | 6 |
