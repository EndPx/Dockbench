package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
)

func stellarTestnetLedger(ctx context.Context) (int64, error) {
	client := &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://soroban-testnet.stellar.org",
		strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"getHealth"}`))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	var reply struct {
		Result struct {
			Status       string
			LatestLedger int64
		}
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 8192)).Decode(&reply) != nil || reply.Result.Status != "healthy" || reply.Result.LatestLedger <= 0 {
		return 0, errors.New("latest Stellar Testnet ledger unavailable")
	}
	return reply.Result.LatestLedger, nil
}

// Refresh only the read projection. The runner remains responsible for
// verifying the channel's on-chain state and eligibility before signing.
func refreshStellarRecovery(ctx context.Context, raw json.RawMessage, latest func(context.Context) (int64, error)) (json.RawMessage, error) {
	var state stellarEvidence
	if err := json.Unmarshal(raw, &state); err != nil {
		return nil, err
	}
	if state.Recovery != "waiting-ledger" {
		return raw, nil
	}
	if state.CurrentLedger <= 0 || state.RefundEligibleLedger <= 0 {
		return nil, errors.New("invalid stored refund ledger")
	}
	current, err := latest(ctx)
	if err != nil {
		return nil, err
	}
	if current < state.CurrentLedger {
		return nil, errors.New("Stellar Testnet RPC is behind stored recovery state")
	}
	state.CurrentLedger = current
	return json.Marshal(state)
}
