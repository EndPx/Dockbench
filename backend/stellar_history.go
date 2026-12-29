package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const stellarTestnetDB = "dockbench_stellar_testnet"
const stellarXLMContract = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"

func (e stellarEvidence) paymentAssetValid() bool {
	switch e.Asset {
	case "XLM":
		return e.SAC == stellarXLMContract && e.Issuer == "" && (e.Decimals == 0 || e.Decimals == 7)
	case "USDC":
		return e.Decimals == 7 && e.Issuer == "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" &&
			e.SAC == "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
	case "MOCKUSDC":
		return e.Decimals == 7 && e.Issuer == "GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI" &&
			e.SAC == "CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ"
	}
	return false
}

type stellarEvidence struct {
	BudgetBaseUnits      int64  `json:"budgetBaseUnits,omitempty"`
	Recovery             string `json:"recovery,omitempty"`
	CurrentLedger        int64  `json:"currentLedger,omitempty"`
	RefundEligibleLedger int64  `json:"refundEligibleLedger,omitempty"`
	NextOperation        string `json:"nextOperation,omitempty"`
	stellarDemoLedger
	Payer            string `json:"payer,omitempty"`
	Recipient        string `json:"recipient,omitempty"`
	PayoutBaseUnits  string `json:"payoutBaseUnits,omitempty"`
	RefundBaseUnits  string `json:"refundBaseUnits,omitempty"`
	Network          string `json:"network"`
	Asset            string `json:"asset"`
	SAC              string `json:"sac"`
	Issuer           string `json:"issuer,omitempty"`
	Decimals         int    `json:"decimals,omitempty"`
	Deposit          string `json:"deposit"`
	Refund           string `json:"refund"`
	FundingHash      string `json:"fundingHash"`
	SettlementStatus string `json:"settlementStatus"`
	SettlementLedger int64  `json:"settlementLedger"`
}

func (e stellarEvidence) valid() bool {
	budget := e.BudgetBaseUnits
	if budget == 0 {
		budget = stellarDemoDeposit
	}
	if !validStellarBudget(budget) {
		return false
	}
	if e.Recovery == "refunded" {
		return e.Network == "stellar:testnet" && e.Asset == "MOCKUSDC" && e.paymentAssetValid() &&
			stellarOwnerKey(e.Payer) != nil && stellarOwnerKey(e.Recipient) != nil && e.Payer != e.Recipient &&
			e.Amount == 0 && e.Usage == (tokenUsage{}) && e.Receipt == "" && e.PayoutBaseUnits == "0" &&
			e.Deposit == strconv.FormatInt(budget, 10) && e.Refund == e.Deposit && e.RefundBaseUnits == e.Deposit &&
			e.SettlementStatus == "SUCCESS" && e.SettlementLedger > 0 && requestKeyPattern.MatchString(e.ID) &&
			stellarContractPattern.MatchString(e.Channel) && stellarHashPattern.MatchString(e.FundingHash) &&
			stellarHashPattern.MatchString(e.Close) && e.Close != e.FundingHash
	}
	return e.Network == "stellar:testnet" && e.paymentAssetValid() &&
		e.SettlementStatus == "SUCCESS" && e.SettlementLedger > 0 && e.Model != "" && e.Receipt != "" &&
		requestKeyPattern.MatchString(e.ID) && stellarContractPattern.MatchString(e.Channel) &&
		stellarHashPattern.MatchString(e.FundingHash) && stellarHashPattern.MatchString(e.Close) && e.Close != e.FundingHash &&
		stellarDemoUsagePriced(e.Usage, e.Amount) && e.Amount <= budget &&
		e.Deposit == strconv.FormatInt(budget, 10) && e.Refund == strconv.FormatInt(budget-e.Amount, 10)
}

func requireStellarTestnetDB(ctx context.Context, db *pgxpool.Pool) error {
	var name string
	if err := db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil {
		return err
	}
	if name != stellarTestnetDB {
		return errors.New("Stellar receipts require the isolated dockbench_stellar_testnet database")
	}
	return nil
}

func linkStellarSettlement(ctx context.Context, tx pgx.Tx, uid string, evidence stellarEvidence) error {
	// Histories only need usage metadata and the receipt, not the AI response.
	evidence.Reply = ""
	payload, err := json.Marshal(evidence)
	if err != nil {
		return err
	}
	result, err := tx.Exec(ctx, `INSERT INTO stellar_testnet_settlements (close_hash, channel, usage_id, user_id, evidence)
		VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, evidence.Close, evidence.Channel, evidence.ID, uid, payload)
	if err != nil || result.RowsAffected() == 1 {
		return err
	}
	var replay bool
	err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM stellar_testnet_settlements
		WHERE close_hash=$1 AND user_id=$2 AND evidence=$3)`, evidence.Close, uid, payload).Scan(&replay)
	if err != nil {
		return err
	}
	if !replay {
		return errors.New("settlement conflicts with existing account, usage or channel binding")
	}
	return nil
}

// Import is a trusted operator action. The verifier checks the RPC transaction
// and token events before passing the evidence to this local CLI.
func importStellarSettlement(email string) error {
	if os.Getenv("DOCKBENCH_STELLAR_TESTNET") != "1" || os.Getenv("DATABASE_URL") == "" {
		return errors.New("stellar-import requires DOCKBENCH_STELLAR_TESTNET=1 and an explicit DATABASE_URL")
	}
	var evidence stellarEvidence
	decoder := json.NewDecoder(io.LimitReader(os.Stdin, 16<<10))
	if err := decoder.Decode(&evidence); err != nil || !evidence.valid() {
		return errors.New("invalid Stellar Testnet evidence")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return errors.New("unexpected data after evidence")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()
	if err := requireStellarTestnetDB(ctx, db); err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var uid string
		if err := tx.QueryRow(ctx, "SELECT id FROM users WHERE email=$1", strings.ToLower(strings.TrimSpace(email))).Scan(&uid); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return errors.New("register the receipt owner in the Testnet workspace first")
			}
			return err
		}
		return linkStellarSettlement(ctx, tx, uid, evidence)
	})
	if err != nil {
		return err
	}
	fmt.Println("Stellar Testnet settlement linked:", evidence.Close)
	return nil
}

func (a *app) stellarSettlements(w http.ResponseWriter, r *http.Request, uid string) {
	if a.stellarOwners == nil {
		a.legacyStellarSettlements(w, r, uid)
		return
	}
	query := r.URL.Query()
	before := query.Get("before")
	if (r.URL.RawQuery != "" && (len(query) != 1 || len(query["before"]) != 1)) ||
		(before != "" && !stellarHashPattern.MatchString(before)) {
		problem(w, 400, "Invalid settlement cursor.")
		return
	}
	if before != "" {
		var found bool
		if err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT FROM stellar_testnet_settlements WHERE user_id=$1 AND close_hash=$2)", uid, before).Scan(&found); err != nil {
			internal(w, err)
			return
		}
		if !found {
			problem(w, 404, "Settlement cursor unavailable.")
			return
		}
	}
	rows, err := a.db.Query(r.Context(), `SELECT evidence,close_hash FROM stellar_testnet_settlements
		WHERE user_id=$1 AND ($2='' OR ((evidence->>'settlementLedger')::bigint,close_hash) <
			(SELECT (evidence->>'settlementLedger')::bigint,close_hash FROM stellar_testnet_settlements WHERE user_id=$1 AND close_hash=$2))
		ORDER BY (evidence->>'settlementLedger')::bigint DESC, close_hash DESC LIMIT 26`, uid, before)
	if err != nil {
		internal(w, err)
		return
	}
	type row struct {
		Evidence json.RawMessage
		Hash     string
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
	if err != nil {
		internal(w, err)
		return
	}
	values := make([]json.RawMessage, 0, min(len(items), 25))
	for _, item := range items[:min(len(items), 25)] {
		values = append(values, item.Evidence)
	}
	cursor := ""
	if len(items) == 26 {
		cursor = items[24].Hash
	}
	respond(w, 200, map[string]any{"items": values, "nextCursor": cursor})
}

func (a *app) legacyStellarSettlements(w http.ResponseWriter, r *http.Request, uid string) {
	rows, err := a.db.Query(r.Context(), `SELECT evidence FROM stellar_testnet_settlements
		WHERE user_id=$1 ORDER BY (evidence->>'settlementLedger')::bigint DESC, close_hash LIMIT 100`, uid)
	if err != nil {
		internal(w, err)
		return
	}
	items, err := pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
	if err != nil {
		internal(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	respond(w, http.StatusOK, map[string]any{"items": items})
}
