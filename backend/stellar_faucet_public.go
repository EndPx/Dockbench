package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var faucetProviderSlots = make(chan struct{}, 2)

type faucetWallet struct {
	Address   string `json:"address"`
	Balance   string `json:"balance"`
	Activated bool   `json:"activated"`
	Ready     bool   `json:"ready"`
	NoWallet  bool   `json:"noWallet"`
	ReadOnly  bool   `json:"readOnly"`
}

type faucetReceipt struct {
	wallet, hash, envelope, status, before, after string
}

func (a *app) faucetCommand(ctx context.Context, result any, input string, args ...string) error {
	runner := a.stellarRunner
	command := exec.CommandContext(ctx, runner.node, append([]string{filepath.Join(filepath.Dir(runner.launcher), "stellar-faucet.mjs")}, args...)...)
	command.Env = []string{
		"DOCKBENCH_STELLAR_FAUCET_APP_SECRET_FILE=" + os.Getenv("DOCKBENCH_STELLAR_FAUCET_APP_SECRET_FILE"),
		"DOCKBENCH_STELLAR_PRIVY_APP_ID=" + a.stellarPrivy.appID,
		"DOCKBENCH_STELLAR_MOCK_ISSUER_FILE=" + runner.issuerFile,
	}
	command.Stdin = strings.NewReader(input)
	output, err := command.Output()
	if err != nil {
		return errors.New("Testnet Faucet provider request failed")
	}
	return json.Unmarshal(output, result)
}

const faucetReceiptColumns = "wallet,tx_hash,coalesce(envelope,''),status,balance_before::text,balance_after::text"

func readFaucetReceipt(row pgx.Row) (faucetReceipt, error) {
	var receipt faucetReceipt
	err := row.Scan(&receipt.wallet, &receipt.hash, &receipt.envelope, &receipt.status, &receipt.before, &receipt.after)
	return receipt, err
}

func lockFaucet(ctx context.Context, tx pgx.Tx) error {
	var locked bool
	if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(7165092)").Scan(&locked); err != nil {
		return err
	}
	if !locked {
		return errStellarWorkspaceBusy
	}
	return nil
}

func (a *app) reconcileFaucet(ctx context.Context, tx pgx.Tx, receipt *faucetReceipt) error {
	if receipt.status != "pending" {
		return nil
	}
	var result struct{ Status string }
	if err := a.faucetCommand(ctx, &result, receipt.envelope, "reconcile", receipt.wallet, receipt.hash); err != nil {
		return err
	}
	switch result.Status {
	case "pending":
		return nil
	case "confirmed", "failed":
		_, err := tx.Exec(ctx, "UPDATE stellar_testnet_faucet_claims SET status=$1 WHERE wallet=$2 AND tx_hash=$3", result.Status, receipt.wallet, receipt.hash)
		receipt.status = result.Status
		return err
	default:
		return errors.New("unexpected Testnet Faucet status")
	}
}

func (a *app) publicStellarFaucet(w http.ResponseWriter, r *http.Request, did string) {
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.RawQuery != "" {
		problem(w, 400, "Unexpected Faucet parameters.")
		return
	}
	claim := r.Method == http.MethodPost
	if claim {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1))
		if err != nil || len(body) != 0 {
			problem(w, 400, "Faucet requests do not accept payloads.")
			return
		}
	}
	select {
	case faucetProviderSlots <- struct{}{}:
		defer func() { <-faucetProviderSlots }()
	default:
		problem(w, 429, "The Testnet Faucet is busy. Retry shortly.")
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 55*time.Second)
	defer cancel()
	var wallet faucetWallet
	if err := a.faucetCommand(ctx, &wallet, "", "wallet", did); err != nil {
		problem(w, 502, "Unable to verify your Stellar wallet.")
		return
	}
	if wallet.NoWallet {
		respond(w, 200, wallet)
		return
	}

	var receipt faucetReceipt
	err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var err error
		receipt, err = readFaucetReceipt(tx.QueryRow(ctx, "SELECT "+faucetReceiptColumns+" FROM stellar_testnet_faucet_claims WHERE wallet=$1", wallet.Address))
		if err == nil || !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if !claim || !wallet.Ready {
			return nil
		}
		if err := lockFaucet(ctx, tx); err != nil {
			return err
		}
		receipt, err = readFaucetReceipt(tx.QueryRow(ctx, "SELECT "+faucetReceiptColumns+" FROM stellar_testnet_faucet_claims WHERE wallet=$1", wallet.Address))
		if err == nil || !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		pending, err := readFaucetReceipt(tx.QueryRow(ctx, "SELECT "+faucetReceiptColumns+" FROM stellar_testnet_faucet_claims WHERE status='pending' LIMIT 1"))
		if err == nil {
			// Persist reconciliation in this transaction. The next request may
			// prepare its envelope once the signer is free.
			return a.reconcileFaucet(ctx, tx, &pending)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var total int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM stellar_testnet_faucet_claims").Scan(&total); err != nil {
			return err
		}
		if total >= 101 {
			return errFaucetBudget
		}
		var prepared struct{ Hash, Envelope, Balance string }
		if err := a.faucetCommand(ctx, &prepared, "", "prepare", wallet.Address); err != nil {
			return err
		}
		receipt, err = readFaucetReceipt(tx.QueryRow(ctx, "INSERT INTO stellar_testnet_faucet_claims (wallet,tx_hash,envelope,status,balance_before) VALUES ($1,$2,$3,'pending',$4::text::bigint) RETURNING "+faucetReceiptColumns, wallet.Address, prepared.Hash, prepared.Envelope, prepared.Balance))
		return err
	})
	wasPending := receipt.status == "pending"
	if err == nil && wasPending {
		err = pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
			if err := lockFaucet(ctx, tx); err != nil {
				return err
			}
			var err error
			receipt, err = readFaucetReceipt(tx.QueryRow(ctx, "SELECT "+faucetReceiptColumns+" FROM stellar_testnet_faucet_claims WHERE wallet=$1", wallet.Address))
			if err != nil {
				return err
			}
			return a.reconcileFaucet(ctx, tx, &receipt)
		})
	}
	if err == nil && wasPending && receipt.status == "confirmed" {
		var updated faucetWallet
		if a.faucetCommand(ctx, &updated, "", "wallet", did) == nil && updated.Address == wallet.Address {
			wallet = updated
		}
	}
	switch {
	case errors.Is(err, errFaucetBudget):
		problem(w, 429, "The Testnet Faucet allocation has been used.")
	case errors.Is(err, errStellarWorkspaceBusy) || (err == nil && claim && wallet.Ready && receipt.hash == ""):
		problem(w, 409, "Another Testnet transaction is being reconciled. Retry shortly.")
	case err != nil:
		problem(w, 502, "Could not confirm the Testnet operation. Retry to reconcile.")
	default:
		response := struct {
			faucetWallet
			CanClaim bool   `json:"canClaim"`
			Pending  bool   `json:"pending"`
			Status   string `json:"status,omitempty"`
			Hash     string `json:"claimHash,omitempty"`
			Before   string `json:"before,omitempty"`
			After    string `json:"after,omitempty"`
		}{faucetWallet: wallet, CanClaim: wallet.Ready && receipt.hash == "", Pending: receipt.status == "pending", Status: receipt.status}
		if receipt.status == "confirmed" {
			response.Hash, response.Before, response.After = receipt.hash, receipt.before, receipt.after
		}
		respond(w, 200, response)
	}
}

var errFaucetBudget = errors.New("Testnet Faucet allocation exhausted")
