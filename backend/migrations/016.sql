DO $$
BEGIN
 IF current_database() IN ('dockbench_stellar_testnet','dockbench_item113_fixture') THEN
  CREATE TABLE stellar_testnet_owners (
    user_id text PRIMARY KEY REFERENCES users(id),
    did text UNIQUE NOT NULL CHECK (did LIKE 'did:privy:%')
  );
  CREATE TABLE stellar_testnet_session_archive (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id),
    payload jsonb NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now()
  );
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='dockbench_stellar_qa_runtime') THEN
   GRANT INSERT (id,email,password_hash) ON users TO dockbench_stellar_qa_runtime;
   GRANT SELECT,INSERT ON stellar_testnet_owners TO dockbench_stellar_qa_runtime;
   GRANT SELECT,INSERT ON stellar_testnet_session_archive TO dockbench_stellar_qa_runtime;
  END IF;
 END IF;
END $$;
