package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type stellarOwnerContext struct{}
type stellarOwnerConfig struct{ relayKey string }

func stellarRelayKey() (string, error) {
	path := os.Getenv("DOCKBENCH_STELLAR_RELAY_KEY_FILE")
	if !filepath.IsAbs(path) {
		return "", errors.New("absolute Stellar relay key path required")
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm() != 0600 {
		return "", errors.New("private Stellar relay key requires mode 0600")
	}
	data, err := os.ReadFile(path)
	key := strings.TrimSpace(string(data))
	if err != nil || !stellarHashPattern.MatchString(key) {
		return "", errors.New("invalid Stellar relay credential")
	}
	return key, nil
}

func (a *app) authorizeStellarPilot(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	if a.stellarOwners == nil {
		return a.stellarPrivy.authorize(next)
	}
	return a.stellarPrivy.authenticate(func(w http.ResponseWriter, r *http.Request, did string) {
		uid := r.Header.Get("Dockbench-Stellar-Owner")
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Dockbench-Stellar-Relay")), []byte(a.stellarOwners.relayKey)) != 1 ||
			len(uid) != 48 || !stellarHashPattern.MatchString(uid+strings.Repeat("0", 16)) {
			problem(w, 403, "Private Stellar owner relay required.")
			return
		}
		if a.hosting != nil && !a.hosting.audience.allows(uid) {
			problem(w, 404, "Hosting is unavailable.")
			return
		}
		err := a.bindStellarOwner(r.Context(), uid, did, false)
		if errors.Is(err, errStellarOwner) {
			problem(w, 403, "Stellar session owner does not match.")
			return
		}
		if err != nil {
			internal(w, err)
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), stellarOwnerContext{}, did)), uid)
	})
}

func (a *app) bindStellarOwner(ctx context.Context, uid, did string, create bool) error {
	return pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var linked string
		err := tx.QueryRow(ctx, "SELECT did FROM stellar_testnet_owners WHERE user_id=$1", uid).Scan(&linked)
		if err == nil {
			if linked != did {
				return errStellarOwner
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var didBound bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM stellar_testnet_owners WHERE did=$1)", did).Scan(&didBound); err != nil {
			return err
		}
		if didBound {
			return errStellarOwner
		}
		// Reads before first enrollment are scoped to this verified primary UID.
		if !create {
			var existing bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM users WHERE id=$1)", uid).Scan(&existing); err != nil {
				return err
			}
			if existing {
				return errStellarOwner
			}
			return nil
		}
		return enrollVerifiedStellarOwner(ctx, tx, uid, did)
	})
}

func enrollVerifiedStellarOwner(ctx context.Context, tx pgx.Tx, uid, did string) error {
	var linked string
	var err error
	if _, err = tx.Exec(ctx, "INSERT INTO users(id,email,password_hash) VALUES ($1,$2,''::bytea) ON CONFLICT (id) DO NOTHING", uid, uid+"@stellar-owner.invalid"); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO stellar_testnet_owners(user_id,did) VALUES ($1,$2) ON CONFLICT DO NOTHING", uid, did); err != nil {
		return err
	}
	err = tx.QueryRow(ctx, "SELECT did FROM stellar_testnet_owners WHERE user_id=$1", uid).Scan(&linked)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && linked != did) {
		return errStellarOwner
	}
	return err
}

func (a *app) rotateStellarSession(ctx context.Context, uid, previous string) error {
	return pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var session, stage string
		var payload []byte
		err := tx.QueryRow(ctx, "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1 FOR UPDATE", uid).Scan(&session, &stage, &payload)
		if errors.Is(err, pgx.ErrNoRows) {
			return errStellarWorkspaceOrder
		}
		if err != nil {
			return err
		}
		if session != previous {
			var archived bool
			if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM stellar_testnet_session_archive WHERE user_id=$1 AND id=$2)", uid, previous).Scan(&archived); err != nil {
				return err
			}
			if archived {
				return nil
			}
			return errStellarWorkspaceOrder
		}
		var evidence stellarEvidence
		if stage != "close" || json.Unmarshal(payload, &evidence) != nil || !evidence.valid() {
			return errStellarWorkspaceOrder
		}
		if _, err = tx.Exec(ctx, "INSERT INTO stellar_testnet_session_archive(id,user_id,payload) VALUES ($1,$2,$3)", session, uid, payload); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET id=$2,stage='ready',payload='{}' WHERE user_id=$1", uid, id())
		return err
	})
}

func (a *app) stellarPaymentConfig(w http.ResponseWriter, r *http.Request, uid string) {
	g := a.aiStellar
	if g == nil || !g.multiOwner || stellarOwnerKey(g.recipient) == nil {
		problem(w, 503, "Stellar Testnet payment is unavailable.")
		return
	}
	if g.hosting && !g.hostingAudience.allows(uid) {
		problem(w, 404, "Hosting is unavailable.")
		return
	}
	models := []map[string]any{{
		"id": g.model, "label": "Granite", "inputBaseUnitsPerToken": stellarDemoInputRate, "outputBaseUnitsPerToken": stellarDemoOutputRate,
	}}
	if g.model != stellarQwenProviderModel && stellarProviderModelAllowed(stellarQwenProviderModel, g.model) {
		models = append(models, map[string]any{
			"id": stellarQwenProviderModel, "label": "Qwen Coder", "inputBaseUnitsPerToken": stellarDemoInputRate, "outputBaseUnitsPerToken": stellarDemoOutputRate,
		})
	}
	config := map[string]any{"network": "stellar:testnet", "asset": "MOCKUSDC", "recipient": g.recipient,
		"budgetBaseUnits": stellarDemoDeposit, "minBudgetBaseUnits": stellarMinBudget, "maxBudgetBaseUnits": stellarDemoDeposit, "acceptNew": g.acceptNew, "models": models}
	if g.hosting {
		config["budgetBaseUnits"] = hostingReserveLimit
		config["minBudgetBaseUnits"] = hostingMinReserve
		config["maxBudgetBaseUnits"] = hostingReserveLimit
		config["hosting"] = map[string]any{"maxSeconds": hostingLimitSeconds, "rateBaseUnits": hostingSecondRate, "dailyRateBaseUnits": hostingDailyRate, "reserveLimitBaseUnits": hostingReserveLimit, "registry": hostingRegistryEnabled(), "autoPort": hostingRegistryEnabled()}
	}
	respond(w, 200, config)
}

const stellarMinBudget = maxInputTokens*stellarDemoInputRate + maxOutputTokens*stellarDemoOutputRate

func validStellarBudget(value int64) bool {
	return value >= stellarMinBudget && value <= stellarDemoDeposit
}

func stellarBudgetQuote(available int64) int64 {
	return min(max(available, 0), stellarDemoDeposit)
}

func (a *app) stellarOwnerQuote(ctx context.Context) (stellarWalletQuote, error) {
	var status struct {
		Address, Network, Asset, Balance string
		Activated, ReadOnly              bool
	}
	did, _ := ctx.Value(stellarOwnerContext{}).(string)
	if did == "" {
		return stellarWalletQuote{}, errStellarOwner
	}
	ctx, cancel := context.WithTimeout(ctx, 24*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, a.stellarRunner.node, filepath.Join(filepath.Dir(a.stellarRunner.launcher), "stellar-faucet.mjs"), "wallet", did)
	cmd.Env = []string{"DOCKBENCH_STELLAR_PRIVY_APP_ID=" + a.stellarPrivy.appID,
		"DOCKBENCH_STELLAR_FAUCET_APP_SECRET_FILE=" + os.Getenv("DOCKBENCH_STELLAR_OWNER_APP_SECRET_FILE")}
	output, err := cmd.Output()
	if err != nil {
		return stellarWalletQuote{}, errors.New("verified Stellar Testnet balance unavailable")
	}
	if json.Unmarshal(output, &status) != nil || stellarOwnerKey(status.Address) == nil || !status.Activated || status.ReadOnly ||
		status.Network != "stellar:testnet" || status.Asset != "MOCKUSDC" {
		return stellarWalletQuote{}, errStellarOwner
	}
	available, err := strconv.ParseInt(status.Balance, 10, 64)
	if err != nil || available < 0 {
		return stellarWalletQuote{}, errors.New("invalid Stellar Testnet balance")
	}
	quote := stellarWalletQuote{Payer: status.Address, Available: available, Budget: stellarBudgetQuote(available), Min: stellarMinBudget, Max: stellarDemoDeposit}
	if a.hosting != nil {
		quote.Min, quote.Max = hostingMinReserve, hostingReserveLimit
		quote.Budget = min(quote.Budget, quote.Max)
	}
	return quote, nil
}

type stellarBudgetChanged struct{ quote stellarWalletQuote }

func (e *stellarBudgetChanged) Error() string { return "requested budget exceeds verified balance" }
func (e *stellarBudgetChanged) Unwrap() error { return errStellarWorkspaceOrder }

type stellarWalletQuote struct {
	Payer     string `json:"payer"`
	Available int64  `json:"availableBaseUnits"`
	Budget    int64  `json:"budgetBaseUnits"`
	Min       int64  `json:"minBudgetBaseUnits"`
	Max       int64  `json:"maxBudgetBaseUnits"`
}

func (a *app) stellarQuote(w http.ResponseWriter, r *http.Request, _ string) {
	if a.stellarOwners == nil {
		problem(w, 404, "Stellar quote unavailable.")
		return
	}
	quote, err := a.stellarOwnerQuote(r.Context())
	if errors.Is(err, errStellarOwner) {
		problem(w, 403, "Verified Stellar Testnet wallet required.")
		return
	}
	if err != nil {
		problem(w, 502, "Testnet wallet balance could not be verified.")
		return
	}
	respond(w, 200, quote)
}

func (a *app) reserveSessionBudget(ctx context.Context, uid string, budget int64) error {
	return a.reserveSessionBudgetWithQuote(ctx, uid, budget, a.stellarOwnerQuote)
}

func (a *app) reserveSessionBudgetWithQuote(ctx context.Context, uid string, budget int64, readQuote func(context.Context) (stellarWalletQuote, error)) error {
	return pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,113))", uid); err != nil {
			return err
		}
		var raw []byte
		var stage string
		err := tx.QueryRow(ctx, "SELECT stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1 FOR UPDATE", uid).Scan(&stage, &raw)
		fresh := errors.Is(err, pgx.ErrNoRows)
		if err != nil && !fresh {
			return err
		}
		if !fresh {
			var state stellarEvidence
			if json.Unmarshal(raw, &state) != nil {
				return errors.New("invalid saved Stellar budget")
			}
			if state.BudgetBaseUnits != 0 {
				if state.BudgetBaseUnits != budget {
					return errStellarWorkspaceOrder
				}
				return nil // Preserve an existing envelope even if its debit has already landed.
			}
			if stage != "ready" {
				return errStellarWorkspaceOrder
			}
		}
		if !validStellarBudget(budget) {
			return errStellarWorkspaceOrder
		}
		quote, err := readQuote(ctx)
		if err != nil {
			return err
		}
		if budget > quote.Budget {
			return &stellarBudgetChanged{quote: quote}
		}
		if fresh {
			did, _ := ctx.Value(stellarOwnerContext{}).(string)
			if did == "" {
				return errStellarOwner
			}
			if err := enrollVerifiedStellarOwner(ctx, tx, uid, did); err != nil {
				return err
			}
		}
		scope, err := json.Marshal(map[string]any{"budgetBaseUnits": budget, "payer": quote.Payer, "recipient": os.Getenv("DOCKBENCH_STELLAR_PAYOUT_ADDRESS")})
		if err != nil {
			return err
		}
		if fresh {
			_, err = tx.Exec(ctx, "INSERT INTO stellar_testnet_demo_sessions(user_id,id,stage,payload) VALUES ($1,$2,'ready',$3)", uid, id(), scope)
		} else {
			_, err = tx.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET payload=$2 WHERE user_id=$1", uid, scope)
		}
		return err
	})
}
