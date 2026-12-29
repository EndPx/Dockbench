package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStellarMultiOwnerRotation(t *testing.T) {
	if os.Getenv("DOCKBENCH_INTEGRATION") != "1" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "dockbench_item113_fixture" {
		t.Fatal("unexpected fixture database")
	}
	if err = migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	a := &app{db: db, stellarOwners: &stellarOwnerConfig{}}
	one, two := id(), id()
	for uid, did := range map[string]string{one: "did:privy:multi-one", two: "did:privy:multi-two"} {
		if err = a.bindStellarOwner(ctx, uid, did, true); err != nil {
			t.Fatal(err)
		}
	}
	if err = a.bindStellarOwner(ctx, one, "did:privy:multi-two", false); !errors.Is(err, errStellarOwner) {
		t.Fatal("cross-owner DID accepted", err)
	}
	if err = a.bindStellarOwner(ctx, id(), "did:privy:multi-one", true); !errors.Is(err, errStellarOwner) {
		t.Fatal("duplicate DID accepted", err)
	}
	first, second := id(), id()
	channel := "C" + strings.Repeat("D", 55)
	proof := stellarEvidence{
		stellarDemoLedger: stellarDemoLedger{ID: id(), Channel: channel, Model: "fixture", Receipt: "receipt", Amount: 221,
			Usage: tokenUsage{Input: 10, Output: 3}, Close: strings.Repeat("c", 64)},
		Network: "stellar:testnet", Asset: "MOCKUSDC", Decimals: 7,
		SAC:     "CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ",
		Issuer:  "GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI",
		Deposit: "10000000", Refund: "9999779", SettlementStatus: "SUCCESS", SettlementLedger: 10, FundingHash: strings.Repeat("a", 64),
	}
	evidence, _ := json.Marshal(proof)
	if _, err = db.Exec(ctx, "INSERT INTO stellar_testnet_demo_sessions(user_id,id,stage,payload) VALUES ($1,$2,'close',$3),($4,$5,'open','{}')", one, first, evidence, two, second); err != nil {
		t.Fatal(err)
	}
	if err = a.rotateStellarSession(ctx, two, first); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("cross-owner rotation accepted", err)
	}
	if err = a.rotateStellarSession(ctx, two, second); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("open channel rotation accepted", err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO stellar_testnet_settlements(close_hash,channel,usage_id,user_id,evidence) VALUES ($1,$2,$3,$4,$5)`,
		proof.Close, channel, proof.ID, one, evidence); err != nil {
		t.Fatal(err)
	}
	for _, check := range []struct {
		uid, target string
		code        int
	}{
		{one, "/api/stellar-qa/settlements", 200},
		{two, "/api/stellar-qa/settlements?before=" + proof.Close, 404},
	} {
		w := httptest.NewRecorder()
		a.stellarSettlements(w, httptest.NewRequest("GET", check.target, nil), check.uid)
		if w.Code != check.code {
			t.Fatal("owner history boundary mismatch", w.Code)
		}
	}
	for range 2 {
		if err = a.rotateStellarSession(ctx, one, first); err != nil {
			t.Fatal(err)
		}
	}
	var newID, stage string
	if err = db.QueryRow(ctx, "SELECT id,stage FROM stellar_testnet_demo_sessions WHERE user_id=$1", one).Scan(&newID, &stage); err != nil || newID == first || stage != "ready" {
		t.Fatal("next session invalid", err)
	}
	// A close worker holds the same lock as inference before either can
	// change a journal or dispatch a provider call.
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(7165092)"); err != nil {
		t.Fatal(err)
	}
	if err = a.advanceStellarWorkspace(ctx, two, "infer", "race", id(), &stellarWorkspaceState{}); !errors.Is(err, errStellarWorkspaceBusy) {
		t.Fatal("inference was not excluded by recovery lock", err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	waiting, _ := json.Marshal(stellarEvidence{Recovery: "waiting-ledger"})
	if _, err = db.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET payload=$2 WHERE user_id=$1", two, waiting); err != nil {
		t.Fatal(err)
	}
	if err = a.advanceStellarWorkspace(ctx, two, "infer", "late", id(), &stellarWorkspaceState{}); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("inference accepted while recovery pending", err)
	}
	balance := int64(90_000)
	var probes int
	quote := func(context.Context) (stellarWalletQuote, error) {
		probes++
		return stellarWalletQuote{Available: balance, Budget: stellarBudgetQuote(balance)}, nil
	}
	if err = a.reserveSessionBudgetWithQuote(ctx, one, 100_000, quote); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("stale quote exceeded current balance", err)
	}
	if err = a.reserveSessionBudgetWithQuote(ctx, one, 80_000, quote); err != nil {
		t.Fatal(err)
	}
	balance = 100_000
	if err = a.reserveSessionBudgetWithQuote(ctx, one, balance, quote); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("reserved budget increased without a new session", err)
	}
	balance = 0
	if err = a.reserveSessionBudgetWithQuote(ctx, one, 80_000, quote); err != nil || probes != 2 {
		t.Fatal("original reservation must remain available for reconciliation", probes, err)
	}
	if validStellarBudget(stellarMinBudget-1) || !validStellarBudget(stellarMinBudget) || stellarBudgetQuote(10_000_001) != 10_000_000 {
		t.Fatal("budget boundaries incorrect")
	}
	newcomer := id()
	newcomerDID := "did:privy:first-open"
	newCtx := context.WithValue(ctx, stellarOwnerContext{}, newcomerDID)
	if err = a.bindStellarOwner(ctx, newcomer, newcomerDID, false); err != nil {
		t.Fatal("first ready/quote denied", err)
	}
	var before int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM users WHERE id=$1", newcomer).Scan(&before); err != nil || before != 0 {
		t.Fatal("read created owner")
	}
	balance = 0
	if err = a.reserveSessionBudgetWithQuote(newCtx, newcomer, 80_000, quote); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("insufficient wallet was enrolled", err)
	}
	if err = db.QueryRow(ctx, "SELECT count(*) FROM users WHERE id=$1", newcomer).Scan(&before); err != nil || before != 0 {
		t.Fatal("failed quote created owner")
	}
	balance = 90_000
	if err = a.reserveSessionBudgetWithQuote(newCtx, newcomer, 80_000, quote); err != nil {
		t.Fatal("first verified open failed", err)
	}
	if err = a.bindStellarOwner(ctx, newcomer, newcomerDID, false); err != nil {
		t.Fatal("persisted owner denied", err)
	}
	if err = a.bindStellarOwner(ctx, id(), newcomerDID, false); !errors.Is(err, errStellarOwner) {
		t.Fatal("cross-UID lookup accepted", err)
	}
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM stellar_testnet_session_archive WHERE user_id=$1 AND id=$2", one, first).Scan(&count); err != nil || count != 1 {
		t.Fatal("history not archived exactly once", err)
	}
}
