-- Item 109. Disable the public Faucet and retain this ledger on rollback.
DO $$
BEGIN
IF current_database() IN ('dockbench_stellar_testnet', 'dockbench_item109_fixture') THEN
CREATE TABLE stellar_testnet_faucet_claims (
    wallet text PRIMARY KEY CHECK (wallet ~ '^G[A-Z2-7]{55}$'),
    network text NOT NULL DEFAULT 'stellar:testnet' CHECK (network = 'stellar:testnet'),
    asset text NOT NULL DEFAULT 'MOCKUSDC' CHECK (asset = 'MOCKUSDC'),
    issuer text NOT NULL DEFAULT 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI'
        CHECK (issuer = 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI'),
    tx_hash text NOT NULL UNIQUE CHECK (tx_hash ~ '^[0-9a-f]{64}$'),
    envelope text,
    status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
    balance_before bigint NOT NULL CHECK (balance_before >= 0),
    balance_after bigint GENERATED ALWAYS AS (balance_before + 10000000) STORED,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (status = 'confirmed' OR envelope IS NOT NULL)
);

CREATE UNIQUE INDEX stellar_testnet_faucet_one_pending
    ON stellar_testnet_faucet_claims ((true)) WHERE status = 'pending';

-- Horizon Testnet transaction operations confirm an issuer payment of
-- exactly 1.0000000 MOCKUSDC to this wallet before the metered settlement.
INSERT INTO stellar_testnet_faucet_claims (wallet, tx_hash, status, balance_before)
VALUES ('GDMH3UDUJW37XHU22XKZOH5BKWXN6AYJUMJ6RY35HWQBGI6RRNR6CGDE',
        '790785158e1e728a30b130806a3d350f192762c5cd99f63077b568737474eb16',
        'confirmed', 0);

    IF current_database() = 'dockbench_stellar_testnet'
       AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'dockbench_stellar_qa_runtime') THEN
        GRANT SELECT, INSERT ON stellar_testnet_faucet_claims TO dockbench_stellar_qa_runtime;
        GRANT UPDATE (status) ON stellar_testnet_faucet_claims TO dockbench_stellar_qa_runtime;
    END IF;
END IF;
END $$;

CREATE TABLE dashboard_privy_identities (
    did text PRIMARY KEY CHECK (did LIKE 'did:privy:%'),
    user_id text NOT NULL UNIQUE REFERENCES users(id),
    linked_at timestamptz NOT NULL DEFAULT now()
);
