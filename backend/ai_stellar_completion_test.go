package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestStellarPaymentReservationAndClosedReplay(t *testing.T) {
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
	a := &app{db: db, stellarRunner: &stellarWorkspaceRunner{}}
	const uid = "mpp-fixture-owner"
	const did = "did:privy:mpp-owner"
	const model = "fixture-model"
	const prompt = "fixture prompt"
	channel := "C" + strings.Repeat("A", 55)
	key := id()
	sum := fmt.Sprintf("%x", sha256.Sum256([]byte(model+"\x00"+prompt)))
	if _, err = db.Exec(ctx, "INSERT INTO users (id,email,password_hash) VALUES ($1,'mpp-owner@example.invalid',''::bytea)", uid); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, "INSERT INTO dashboard_privy_identities (did,user_id) VALUES ($1,$2)", did, uid); err != nil {
		t.Fatal(err)
	}
	if _, err = a.stellarReservation(ctx, uid, "did:privy:other", key, sum, channel); !errors.Is(err, errStellarOwner) {
		t.Fatal("cross-DID reservation", err)
	}
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if bound, err := a.stellarReservation(ctx, uid, did, key, sum, channel); err != nil || bound != channel {
				t.Error("duplicate reservation failed", err)
			}
		}()
	}
	wg.Wait()
	if _, err = a.stellarReservation(ctx, uid, did, key, strings.Repeat("1", 64), channel); !errors.Is(err, errAIPaymentConflict) {
		t.Fatal("payload switch accepted", err)
	}
	if _, err = a.stellarReservation(ctx, uid, did, key, sum, "C"+strings.Repeat("B", 55)); !errors.Is(err, errAIPaymentConflict) {
		t.Fatal("channel switch accepted", err)
	}
	var count int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM ai_stellar_requests WHERE user_id=$1 AND request_key=$2", uid, key).Scan(&count); err != nil || count != 1 {
		t.Fatal("reservation count", count, err)
	}
	creditKey := id()
	if _, err = db.Exec(ctx, "INSERT INTO ai_requests(id,user_id,status,request_key) VALUES ($1,$2,'refunded',$3)", id(), uid, creditKey); err != nil {
		t.Fatal(err)
	}
	if _, err = a.stellarReservation(ctx, uid, did, creditKey, sum, channel); !errors.Is(err, errAIPaymentConflict) {
		t.Fatal("credit key changed route", err)
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	a.meteredChat(recorder, request, uid, key, "api", []chatMessage{{Role: "user", Content: prompt}},
		aiModel{ID: "fixture", Model: model, Pricing: newTokenPricing(17, 112)}, aiProvider{})
	if recorder.Code != 409 || !strings.Contains(recorder.Body.String(), "payment_request_conflict") {
		t.Fatal("Stellar key accepted on credit path")
	}

	proof := stellarEvidence{
		stellarDemoLedger: stellarDemoLedger{ID: id(), Channel: channel, Model: model, Receipt: "fixture-receipt", Reply: "saved", Amount: 221, Usage: tokenUsage{Input: 10, Output: 3}},
		Network:           "stellar:testnet", Asset: "MOCKUSDC", Decimals: 7,
		SAC:         "CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ",
		Issuer:      "GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI",
		FundingHash: strings.Repeat("a", 64),
	}
	payment, _ := json.Marshal(proof)
	proof.Close = strings.Repeat("b", 64)
	proof.Deposit, proof.Refund, proof.SettlementStatus, proof.SettlementLedger = "10000000", "9999779", "SUCCESS", 10
	settlement, _ := json.Marshal(proof)
	if _, err = db.Exec(ctx, "INSERT INTO stellar_testnet_demo_sessions(user_id,id,stage,payload) VALUES ($1,$2,'close',$3)", uid, id(), settlement); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO stellar_testnet_completion_receipts (user_id,channel,turn_key,prompt_hash,evidence)
		VALUES ($1,$2,$3,$4,$5)`, uid, channel, key, sum, payment); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO stellar_testnet_settlements(close_hash,channel,usage_id,user_id,evidence)
		VALUES ($1,$2,$3,$4,$5)`, proof.Close, channel, proof.ID, uid, settlement); err != nil {
		t.Fatal(err)
	}
	// Simulate a later session replacing the UI's current session row.
	if _, err = db.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET stage='ready',payload='{}' WHERE user_id=$1", uid); err != nil {
		t.Fatal(err)
	}
	// Another account's Prepare holds the shared runner lock.
	worker, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer worker.Rollback(ctx)
	if _, err = worker.Exec(ctx, "SELECT pg_advisory_xact_lock(7165092)"); err != nil {
		t.Fatal(err)
	}
	state := stellarWorkspaceState{expectedChannel: channel, expectedModel: model, replayOnly: true}
	if err = a.advanceStellarWorkspace(ctx, uid, "infer", prompt, key, &state); err != nil {
		t.Fatal(err)
	}
	var replay stellarEvidence
	if err = json.Unmarshal(state.Chat, &replay); err != nil || replay.Close != proof.Close || replay.Reply != "saved" || replay.Amount != 221 {
		t.Fatal("closed replay did not return saved receipt and final hash", err)
	}
	if err = a.advanceStellarWorkspace(ctx, uid, "infer", "changed", key, &state); !errors.Is(err, errStellarChatConflict) {
		t.Fatal("pre-lock replay accepted changed payload", err)
	}
	if err = a.advanceStellarWorkspace(ctx, "unrelated-owner", "infer", prompt, key, &state); !errors.Is(err, errStellarWorkspaceBusy) {
		t.Fatal("another UID reached saved completion under lock", err)
	}
	if err = db.QueryRow(ctx, "SELECT count(*) FROM stellar_testnet_completion_receipts WHERE user_id=$1 AND channel=$2", uid, channel).Scan(&count); err != nil || count != 1 {
		t.Fatal("replay changed receipt count", err)
	}
	if err = worker.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if err = a.advanceStellarWorkspace(ctx, uid, "infer", prompt, id(), &state); !errors.Is(err, errStellarWorkspaceOrder) {
		t.Fatal("replay-only accepts a fresh inference", err)
	}
	if err = a.advanceStellarWorkspace(ctx, uid, "infer", "changed", key, &state); !errors.Is(err, errStellarChatConflict) {
		t.Fatal("closed replay accepts changed payload", err)
	}
}
