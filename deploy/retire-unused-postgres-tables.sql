\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE dockbench_profile_options (profile text NOT NULL, apply_changes boolean NOT NULL);
INSERT INTO dockbench_profile_options VALUES (:'profile', :'apply'::boolean);

DO $profile$
DECLARE
    selected text;
    expected_db text;
    expected_port integer;
    retained text[];
    candidate record;
    rows_found bigint;
    archived_count integer := 0;
BEGIN
    SELECT profile INTO STRICT selected FROM dockbench_profile_options;
    CASE selected
        WHEN 'app' THEN
            expected_db := 'dockbench';
            expected_port := 55440;
            retained := ARRAY['users','dashboard_privy_identities','ai_api_keys','ai_provider_quota',
                              'ai_requests','ai_stellar_requests','beta_waitlist','deployments',
                              'ledger','schema_migrations','support_tickets','topups'];
        WHEN 'faucet' THEN
            expected_db := 'dockbench_stellar_testnet';
            expected_port := 55440;
            retained := ARRAY['users','schema_migrations','stellar_testnet_demo_sessions',
                              'stellar_testnet_faucet_claims','stellar_testnet_settlements'];
        WHEN 'ai' THEN
            expected_db := 'dockbench_stellar_testnet';
            expected_port := 55439;
            retained := ARRAY['users','schema_migrations','stellar_testnet_demo_sessions',
                              'stellar_testnet_owners','stellar_testnet_completion_receipts',
                              'stellar_testnet_session_archive','stellar_testnet_settlements'];
        WHEN 'hosting' THEN
            expected_db := 'dockbench_stellar_testnet';
            expected_port := 55444;
            retained := ARRAY['users','schema_migrations','stellar_testnet_demo_sessions',
                              'stellar_testnet_owners','stellar_testnet_session_archive',
                              'stellar_testnet_settlements'];
        ELSE
            RAISE EXCEPTION 'Unknown Dockbench database profile';
    END CASE;

    IF current_database() <> expected_db OR current_setting('port')::integer <> expected_port THEN
        RAISE EXCEPTION 'Profile % requires database % and port %', selected, expected_db, expected_port;
    END IF;

    IF EXISTS (
        SELECT FROM unnest(retained) AS wanted(table_name)
        WHERE to_regclass(format('public.%I', wanted.table_name)) IS NULL
    ) THEN
        RAISE EXCEPTION 'Required active table is absent from profile %', selected;
    END IF;

    CREATE SCHEMA IF NOT EXISTS dockbench_retired_20261229;
    REVOKE ALL ON SCHEMA dockbench_retired_20261229 FROM PUBLIC;

    FOR candidate IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> ALL(retained)
        ORDER BY tablename
    LOOP
        EXECUTE format('SELECT count(*) FROM public.%I', candidate.tablename) INTO rows_found;

        IF rows_found <> 0 THEN
            IF NOT (
                selected IN ('ai', 'hosting')
                AND candidate.tablename = 'stellar_testnet_faucet_claims'
                AND rows_found = 1
                AND EXISTS (
                    SELECT FROM public.stellar_testnet_faucet_claims
                    WHERE tx_hash = '790785158e1e728a30b130806a3d350f192762c5cd99f63077b568737474eb16'
                      AND status = 'confirmed'
                )
            ) THEN
                RAISE EXCEPTION 'Unexpected production rows in %.%: %', selected, candidate.tablename, rows_found;
            END IF;
        END IF;

        IF to_regclass(format('dockbench_retired_20261229.%I', candidate.tablename)) IS NOT NULL THEN
            RAISE EXCEPTION 'Archive already contains %', candidate.tablename;
        END IF;

        EXECUTE format('ALTER TABLE public.%I SET SCHEMA dockbench_retired_20261229', candidate.tablename);
        archived_count := archived_count + 1;
    END LOOP;

    IF EXISTS (
        SELECT FROM pg_constraint AS fk
        JOIN pg_class AS referencing ON referencing.oid = fk.conrelid
        JOIN pg_namespace AS from_schema ON from_schema.oid = referencing.relnamespace
        JOIN pg_class AS target ON target.oid = fk.confrelid
        JOIN pg_namespace AS to_schema ON to_schema.oid = target.relnamespace
        WHERE fk.contype = 'f' AND from_schema.nspname = 'public'
          AND to_schema.nspname = 'dockbench_retired_20261229'
    ) THEN
        RAISE EXCEPTION 'An active constraint depends on a retired table';
    END IF;

    RAISE NOTICE 'Dockbench profile %: % active, % retired', selected, cardinality(retained), archived_count;
END
$profile$;

\if :apply
COMMIT;
\else
ROLLBACK;
\endif
