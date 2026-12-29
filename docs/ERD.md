# Dockbench ERD

The physical keys below were checked read-only against `pg_constraint` on all four production databases on 29 December 2026. The [API contract](./API-CONTRACT.md) describes how the application uses these stores. The [migrations](../backend/migrations) are the schema source.

## Database boundaries

| PostgreSQL database role | Tables | Tables with PK | Tables with at least one FK |
| --- | ---: | ---: | ---: |
| Application | 14 | 14 | 11 |
| Faucet | 14 | 14 | 10 |
| AI payments | 18 | 18 | 14 |
| Hosting payments | 18 | 18 | 14 |

All 64 table instances have a primary key. Some migration-managed tables appear in more than one database. A repeated name identifies a separate table in each listed database.

- The application database owns Dockbench accounts, Privy links, sandbox credits, and AI request reservations.
- The AI and Hosting databases have separate channel sessions and settlement histories. Their foreign keys point to the local `users` table for that database. The authenticated gateway validates the link to the application account before relaying an owner-scoped request.
- The Faucet ledger identifies a claim by its Stellar wallet. Its wallet PK enforces one row per wallet and its `tx_hash` UNIQUE constraint protects transaction identity.
- Redis stores dashboard session mappings as key-value records outside PostgreSQL.

## Main application relationships

The diagram shows SQL foreign keys in the application database. The API-key reference on a request is optional.

```mermaid
erDiagram
    USERS ||--o| DASHBOARD_PRIVY_IDENTITIES : links
    USERS ||--o{ AI_API_KEYS : issues
    USERS ||--o{ AI_REQUESTS : owns
    USERS ||--o{ AI_STELLAR_REQUESTS : reserves
    AI_API_KEYS o|--o{ AI_REQUESTS : authorizes
    USERS ||--o{ TOPUPS : owns
    USERS ||--o{ LEDGER : owns
    USERS ||--o{ DEPLOYMENTS : owns
    USERS ||--o{ SUPPORT_TICKETS : owns
    USERS ||--o{ BETA_WAITLIST : joins
    USERS ||--o| STELLAR_TESTNET_DEMO_SESSIONS : owns
    USERS ||--o{ STELLAR_TESTNET_SETTLEMENTS : owns
```

## Payment database relationships

The AI and Hosting payment databases each have the following local SQL relationships for channel state and receipts. Funding and close hashes identify Stellar transactions.

```mermaid
erDiagram
    USERS ||--o| STELLAR_TESTNET_OWNERS : maps
    USERS ||--o| STELLAR_TESTNET_DEMO_SESSIONS : owns
    USERS ||--o{ STELLAR_TESTNET_SESSION_ARCHIVE : owns
    USERS ||--o{ STELLAR_TESTNET_COMPLETION_RECEIPTS : owns
    USERS ||--o{ STELLAR_TESTNET_SETTLEMENTS : owns
```

## Physical keys by table

The final column lists declared UNIQUE constraints. A dash in the FK column means the production table has no foreign-key constraint. Every table reference in this inventory stays within its own database.

| Table | Database roles | Primary key | Foreign keys | Other UNIQUE constraints |
| --- | --- | --- | --- | --- |
| `ai_api_keys` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | `(digest)` |
| `ai_provider_quota` | Application, Faucet, AI payments, Hosting payments | `(starts_at, period)` | — | — |
| `ai_requests` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(api_key_id) REFERENCES ai_api_keys(id)`<br>`(user_id) REFERENCES users(id)` | — |
| `ai_stellar_requests` | Application, AI payments, Hosting payments | `(user_id, request_key)` | `(user_id) REFERENCES users(id)` | — |
| `beta_waitlist` | Application, Faucet, AI payments, Hosting payments | `(user_id, feature)` | `(user_id) REFERENCES users(id) ON DELETE CASCADE` | — |
| `dashboard_privy_identities` | Application, Faucet, AI payments, Hosting payments | `(did)` | `(user_id) REFERENCES users(id)` | `(user_id)` |
| `deployments` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | — |
| `ledger` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | `(kind, reference_id)` |
| `schema_migrations` | Application, Faucet, AI payments, Hosting payments | `(version)` | — | — |
| `stellar_testnet_completion_receipts` | AI payments, Hosting payments | `(user_id, channel, turn_key)` | `(user_id) REFERENCES users(id)` | — |
| `stellar_testnet_demo_sessions` | Application, Faucet, AI payments, Hosting payments | `(user_id)` | `(user_id) REFERENCES users(id)` | `(id)` |
| `stellar_testnet_faucet_claims` | Faucet, AI payments, Hosting payments | `(wallet)` | — | `(tx_hash)` |
| `stellar_testnet_owners` | AI payments, Hosting payments | `(user_id)` | `(user_id) REFERENCES users(id)` | `(did)` |
| `stellar_testnet_session_archive` | AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | — |
| `stellar_testnet_settlements` | Application, Faucet, AI payments, Hosting payments | `(close_hash)` | `(user_id) REFERENCES users(id)` | `(channel)`<br>`(usage_id)` |
| `support_tickets` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | `(user_id, request_key)` |
| `topups` | Application, Faucet, AI payments, Hosting payments | `(id)` | `(user_id) REFERENCES users(id)` | — |
| `users` | Application, Faucet, AI payments, Hosting payments | `(id)` | — | `(email)`<br>`(firebase_uid)`<br>`(google_subject)` |

The standalone table types are `users`, `schema_migrations`, `ai_provider_quota`, and `stellar_testnet_faucet_claims`. Each uses a primary key appropriate to its own records. The ledger's `reference_id` is a polymorphic reference interpreted with `kind`. The pair is unique, and Dockbench records the ledger entry in the transaction that confirms the debit or top-up.
