-- A reserved owner/key can never switch from Stellar to credit.
CREATE TABLE ai_stellar_requests (
    user_id text NOT NULL REFERENCES users(id),
    request_key text NOT NULL,
    did text NOT NULL,
    channel text NOT NULL CHECK (channel ~ '^C[A-Z2-7]{55}$'),
    fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, request_key)
);

DO $$
BEGIN
    IF current_database() IN ('dockbench_stellar_testnet', 'dockbench_item113_fixture') THEN
        CREATE TABLE stellar_testnet_completion_receipts (
            user_id text NOT NULL REFERENCES users(id),
            channel text NOT NULL,
            turn_key text NOT NULL,
            prompt_hash text NOT NULL,
            evidence jsonb NOT NULL,
            PRIMARY KEY (user_id, channel, turn_key)
        );
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'dockbench_stellar_qa_runtime') THEN
            GRANT SELECT, INSERT ON stellar_testnet_completion_receipts TO dockbench_stellar_qa_runtime;
        END IF;
    END IF;
END $$;
