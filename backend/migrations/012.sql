CREATE TABLE stellar_testnet_settlements (
    close_hash text PRIMARY KEY CHECK (close_hash ~ '^[0-9a-f]{64}$'),
    channel text NOT NULL UNIQUE,
    usage_id text NOT NULL UNIQUE,
    user_id text NOT NULL REFERENCES users(id),
    evidence jsonb NOT NULL
);
CREATE INDEX stellar_testnet_settlements_user ON stellar_testnet_settlements(user_id);
