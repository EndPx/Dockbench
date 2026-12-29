CREATE TABLE stellar_testnet_demo_sessions (
    user_id text PRIMARY KEY REFERENCES users(id),
    id text NOT NULL UNIQUE,
    stage text NOT NULL CHECK (stage IN ('ready', 'open', 'infer', 'close')),
    payload jsonb NOT NULL DEFAULT '{}'
);
