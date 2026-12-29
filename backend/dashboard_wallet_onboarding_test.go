package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestDashboardStellarWalletOnboarding(t *testing.T) {
	const did = "did:privy:fixture"
	const address = "GA2242THTLFWPCW2SF3TTLDWJ3C543UUNFTFIMDJUZYXNW2EMEAXZBRH"
	auth := &dashboardPrivyAuth{gate: &stellarPrivyGate{appID: "fixture"}, appSecret: "fixture"}
	var requests int
	var operation string
	linked := false
	checksAfterCreate := 0
	auth.client = &http.Client{Transport: privyFixtureTransport(func(r *http.Request) (*http.Response, error) {
		switch r.Method {
		case http.MethodGet:
			if requests > 0 && checksAfterCreate >= 1 { linked = true }
			if requests > 0 { checksAfterCreate++ }
			profile := `{"id":"did:privy:fixture","linked_accounts":[]}`
			if linked {
				profile = `{"id":"did:privy:fixture","linked_accounts":[{"type":"wallet","chain_type":"stellar","address":"` + address + `"}]}`
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(profile))}, nil
		case http.MethodPost:
			requests++
			checksAfterCreate = 0
			key := r.Header.Get("privy-idempotency-key")
			var input map[string]json.RawMessage
			if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
				t.Fatal(err)
			}
			if r.URL.Path != "/v1/wallets" || len(key) != 64 || (operation != "" && key != operation) ||
				string(input["chain_type"]) != `"stellar"` || string(input["owner"]) != `{"user_id":"did:privy:fixture"}` ||
				string(input["entity"]) != `{"id":"did:privy:fixture","type":"user"}` || len(input["additional_signers"]) != 0 ||
				string(input["external_id"]) != "\"" + key + "\"" {
				t.Fatal("wallet creation changed the owner, chain or idempotency scope")
			}
			operation = key
			wallet := `{"chain_type":"stellar","address":"` + address + `","owner_id":"fixture","additional_signers":[]}`
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(wallet))}, nil
		default:
			t.Fatalf("unexpected method %s", r.Method)
			return nil, nil
		}
	})}
	// A retry before the profile has caught up uses the original operation.
	for range 2 {
		linked = false
		checksAfterCreate = 0
		if err := auth.ensureStellarWallet(t.Context(), did); err != nil {
			t.Fatal(err)
		}
	}
	linked = true
	if err := auth.ensureStellarWallet(t.Context(), did); err != nil || requests != 2 {
		t.Fatalf("linked wallet was not reused: %d creates, %v", requests, err)
	}
}
