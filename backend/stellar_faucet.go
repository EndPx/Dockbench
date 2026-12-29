package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

func (a *app) stellarFaucet(w http.ResponseWriter, r *http.Request, uid string) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 130*time.Second)
	defer cancel()
	_, err := a.db.Exec(ctx, "INSERT INTO stellar_testnet_demo_sessions (user_id,id,stage) VALUES ($1,$2,'ready') ON CONFLICT (user_id) DO NOTHING", uid, id())
	if err != nil {
		internal(w, err)
		return
	}
	step := "wallet"
	if r.Method == http.MethodPost {
		step = "claim"
	}
	var data []byte
	err = pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var locked bool
		if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(7165092)").Scan(&locked); err != nil {
			return err
		}
		if !locked {
			return errStellarWorkspaceBusy
		}
		var session string
		if err := tx.QueryRow(ctx, "SELECT id FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&session); err != nil {
			return err
		}
		result, err := a.stellarRunner.run(ctx, session, step, "")
		if err != nil {
			return err
		}
		if !json.Valid(result) {
			return errors.New("invalid faucet state")
		}
		data = result
		return nil
	})
	if errors.Is(err, errStellarWorkspaceBusy) {
		problem(w, http.StatusConflict, "Another Stellar operation is in progress. Retry shortly.")
		return
	}
	if err != nil {
		log.Printf("Stellar faucet %s: %v", step, err)
		problem(w, http.StatusBadGateway, "Could not confirm the Testnet wallet operation. Retry to reconcile.")
		return
	}
	respond(w, 200, json.RawMessage(data))
}
