package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Run only with a fresh, disposable PostgreSQL database on Starfruit.
func TestPublicFaucetJournal(t *testing.T) {
	dsn := os.Getenv("DOCKBENCH_FAUCET_TEST_DB")
	if dsn == "" {
		t.Skip("disposable PostgreSQL fixture required")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err := db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "dockbench_item109_fixture" {
		t.Fatal("unexpected fixture database", err)
	}
	if err := migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := migrate(ctx, db); err != nil {
		t.Fatal("migration retry:", err)
	}

	dir := t.TempDir()
	helper := filepath.Join(dir, "provider")
	fixture := `#!/bin/sh
set -eu
base=$(dirname "$0")
walletA=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
walletB=GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI
qa=GDMH3UDUJW37XHU22XKZOH5BKWXN6AYJUMJ6RY35HWQBGI6RRNR6CGDE
case "$2" in
wallet)
  case "$3" in
    did:privy:new|did:privy:same) wallet=$walletA; balance=0 ;;
    did:privy:other|did:privy:no-trust) wallet=$walletB; balance=0 ;;
    did:privy:qa) wallet=$qa; balance=9998520 ;;
    did:privy:none) echo '{"noWallet":true}'; exit ;;
    *) exit 1 ;;
  esac
  ready=true
  if [ "$3" = did:privy:no-trust ]; then ready=false; fi
  printf '{"address":"%s","balance":"%s","activated":true,"ready":%s}\n' "$wallet" "$balance" "$ready"
  ;;
prepare)
  printf '%s\n' "$3" >> "$base/prepared"
  if [ "$3" = "$walletA" ]; then n=1; else n=2; fi
  printf '{"hash":"%064d","envelope":"envelope-%s","balance":"0"}\n' "$n" "$n"
  ;;
reconcile)
  tx=$(cat)
  printf '%s\n' "$tx" >> "$base/submitted"
  if [ "$tx" = envelope-1 ] && [ ! -f "$base/confirm" ]; then
    echo '{"status":"pending"}'
  else
    echo '{"status":"confirmed"}'
  fi
  ;;
esac
`
	if err := os.WriteFile(helper, []byte(fixture), 0700); err != nil {
		t.Fatal(err)
	}
	makeApp := func() *app {
		return &app{db: db, stellarPrivy: &stellarPrivyGate{}, stellarRunner: &stellarWorkspaceRunner{node: helper}}
	}
	call := func(a *app, method, did, body string) (int, map[string]any) {
		t.Helper()
		req := httptest.NewRequest(method, "/api/stellar-qa/faucet", strings.NewReader(body))
		res := httptest.NewRecorder()
		a.publicStellarFaucet(res, req, "did:privy:"+did)
		var data map[string]any
		if err := json.Unmarshal(res.Body.Bytes(), &data); err != nil {
			t.Error(err)
		}
		return res.Code, data
	}
	a := makeApp()
	if status, data := call(a, http.MethodPost, "none", ""); status != 200 || data["noWallet"] != true {
		t.Fatalf("no wallet: %d %v", status, data)
	}
	if status, data := call(a, http.MethodPost, "no-trust", ""); status != 200 || data["canClaim"] != false {
		t.Fatalf("missing trustline: %d %v", status, data)
	}
	if status, _ := call(a, http.MethodPost, "new", `{"address":"other","network":"mainnet"}`); status != 400 {
		t.Fatal("rejected address and Mainnet payload:", status)
	}
	if status, data := call(a, http.MethodPost, "qa", ""); status != 200 || data["claimHash"] != "790785158e1e728a30b130806a3d350f192762c5cd99f63077b568737474eb16" || data["balance"] != "9998520" {
		t.Fatalf("historical QA receipt: %d %v", status, data)
	}

	var parallel sync.WaitGroup
	for range 2 {
		parallel.Add(1)
		go func() {
			defer parallel.Done()
			status, data := call(a, http.MethodPost, "new", "")
			if !(status == 200 && data["pending"] == true) && status != 409 {
				t.Errorf("parallel request: %d %v", status, data)
			}
		}()
	}
	parallel.Wait()
	if status, _ := call(a, http.MethodPost, "other", ""); status != 409 {
		t.Fatal("issuer sequence was not reserved by the pending claim:", status)
	}
	submitted, err := os.ReadFile(filepath.Join(dir, "submitted"))
	if err != nil || !strings.Contains(string(submitted), "envelope-1") || strings.Contains(string(submitted), "envelope-2") {
		t.Fatal("unexpected submission before reconciliation", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "confirm"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	restarted := makeApp()
	wantHash := strings.Repeat("0", 63) + "1"
	for _, did := range []string{"new", "same"} {
		status, data := call(restarted, http.MethodGet, did, "")
		if status != 200 || data["claimHash"] != wantHash || data["after"] != "10000000" {
			t.Fatalf("reload receipt: %d %v", status, data)
		}
	}
	if status, data := call(restarted, http.MethodPost, "other", ""); status != 200 || data["claimHash"] == wantHash || data["after"] != "10000000" {
		t.Fatalf("second wallet: %d %v", status, data)
	}
	prepared, err := os.ReadFile(filepath.Join(dir, "prepared"))
	if err != nil || len(strings.Fields(string(prepared))) != 2 {
		t.Fatalf("expected exactly one envelope per wallet, got %q, %v", prepared, err)
	}
}
