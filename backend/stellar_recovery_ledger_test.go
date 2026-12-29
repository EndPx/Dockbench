package main

import (
	"context"
	"encoding/json"
	"testing"
)

func TestStellarRecoveryLedgerProjection(t *testing.T) {
	stored := json.RawMessage(`{"recovery":"waiting-ledger","currentLedger":100,"refundEligibleLedger":200,"nextOperation":"refund"}`)
	ctx := context.Background()
	fresh, err := refreshStellarRecovery(ctx, stored, func(context.Context) (int64, error) { return 200, nil })
	var result stellarEvidence
	if err != nil || json.Unmarshal(fresh, &result) != nil || result.CurrentLedger != 200 ||
		result.RefundEligibleLedger != 200 || result.Recovery != "waiting-ledger" {
		t.Fatal("projection did not refresh ledger", err)
	}
	if _, err := refreshStellarRecovery(ctx, stored, func(context.Context) (int64, error) { return 99, nil }); err == nil {
		t.Fatal("stale RPC accepted")
	}
	if got, err := refreshStellarRecovery(ctx, json.RawMessage(`{}`), func(context.Context) (int64, error) {
		t.Fatal("normal session queried RPC")
		return 0, nil
	}); err != nil || string(got) != "{}" {
		t.Fatal("normal session changed", err)
	}
}
