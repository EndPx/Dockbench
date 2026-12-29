ALTER TABLE ai_stellar_requests
    ADD COLUMN api_key_id text REFERENCES ai_api_keys(id),
    ADD COLUMN model text,
    ADD COLUMN input_tokens integer CHECK (input_tokens >= 0),
    ADD COLUMN output_tokens integer CHECK (output_tokens >= 0),
    ADD COLUMN amount_base_units bigint CHECK (amount_base_units >= 0);

CREATE INDEX ai_stellar_usage_owner_time ON ai_stellar_requests (user_id, created_at DESC)
    WHERE amount_base_units IS NOT NULL;
