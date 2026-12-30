package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type stellarWorkspaceRunner struct {
	email, root, node, launcher, wasm, binary string
	asset, issuerFile                         string
	chatKey                                   string
	hosting                                   bool
}

func configureStellarWorkspaceRunner() (*stellarWorkspaceRunner, error) {
	email := strings.ToLower(strings.TrimSpace(os.Getenv("DOCKBENCH_STELLAR_DEMO_EMAIL")))
	if email == "" && os.Getenv("DOCKBENCH_STELLAR_MULTI_OWNER_PILOT") != "1" {
		return nil, nil
	}
	r := &stellarWorkspaceRunner{
		email:      email,
		root:       os.Getenv("DOCKBENCH_STELLAR_SESSION_ROOT"),
		node:       os.Getenv("DOCKBENCH_STELLAR_NODE"),
		launcher:   os.Getenv("DOCKBENCH_STELLAR_LAUNCHER"),
		wasm:       os.Getenv("DOCKBENCH_CHANNEL_WASM"),
		asset:      env("DOCKBENCH_STELLAR_ASSET", "USDC"),
		issuerFile: os.Getenv("DOCKBENCH_STELLAR_MOCK_ISSUER_FILE"),
		chatKey:    os.Getenv("DOCKBENCH_STELLAR_CHAT_KEY"),
		hosting:    os.Getenv("DOCKBENCH_HOSTING_PILOT") == "1",
	}
	if r.asset != "USDC" && (r.asset != "MOCKUSDC" || (!filepath.IsAbs(r.issuerFile) && os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") != "1")) {
		return nil, errors.New("Stellar workspace requires USDC or a private MOCKUSDC issuer file")
	}
	if r.chatKey != "" && (len(r.chatKey) < 32 || r.asset != "MOCKUSDC" || os.Getenv("DOCKBENCH_PUBLIC_ORIGIN") != "") {
		return nil, errors.New("Stellar chat key requires local MOCKUSDC and at least 32 characters")
	}
	for _, path := range []string{r.root, r.node, r.launcher, r.wasm} {
		if !filepath.IsAbs(path) {
			return nil, errors.New("Stellar workspace requires absolute session root, Node, launcher and WASM paths")
		}
	}
	if err := os.MkdirAll(r.root, 0700); err != nil {
		return nil, err
	}
	var err error
	r.binary, err = os.Executable()
	return r, err
}

type stellarWorkspaceState struct {
	SessionID                      string          `json:"sessionId,omitempty"`
	MultiOwner                     bool            `json:"multiOwner,omitempty"`
	Stage                          string          `json:"stage"`
	Data                           json.RawMessage `json:"data"`
	Preview                        string          `json:"preview,omitempty"`
	OwnerConsent                   bool            `json:"ownerConsent,omitempty"`
	replayOnly                     bool
	ChatOnly                       bool            `json:"chatOnly,omitempty"`
	Chat                           json.RawMessage `json:"-"`
	expectedChannel, expectedModel string
}

var errStellarWorkspaceBusy = errors.New("Stellar operation in progress")
var errStellarWorkspaceOrder = errors.New("Stellar operation is not available at the current stage")
var errStellarChatConflict = errors.New("This inference key already belongs to a different prompt")
var stellarStageOrder = map[string]int{"ready": 0, "open": 1, "infer": 2, "close": 3}

type stellarBudgetContext struct{}
type stellarPayerContext struct{}
type stellarInferenceModelContext struct{}

func (r *stellarWorkspaceRunner) run(ctx context.Context, session, step, turn string) ([]byte, error) {
	directory := filepath.Join(r.root, session)
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, r.node, r.launcher, r.binary, directory, r.wasm, "--"+step)
	cmd.Env = []string{"DOCKBENCH_STELLAR_JOURNAL_ADDR=127.0.0.1:18185", "DOCKBENCH_STELLAR_STREAM=1",
		"DOCKBENCH_STELLAR_ASSET=" + r.asset, "DOCKBENCH_STELLAR_MOCK_ISSUER_FILE=" + r.issuerFile,
		"DOCKBENCH_STELLAR_CHAT_TURN=" + turn}
	for _, name := range []string{"PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR"} {
		if value, ok := os.LookupEnv(name); ok {
			cmd.Env = append(cmd.Env, name+"="+value)
		}
	}
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") == "1" {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_JOURNAL_ADDR=127.0.0.1:18186",
			"DOCKBENCH_STELLAR_OWNER_CONSENT_QA=1", "DOCKBENCH_STELLAR_PUBLIC_FAUCET=1")
	}
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1" {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_OWNER_CONSENT=1", "DOCKBENCH_STELLAR_PUBLIC_FAUCET=1",
			"DOCKBENCH_STELLAR_JOURNAL_ADDR=127.0.0.1:18186",
			"DOCKBENCH_STELLAR_PAYOUT_ADDRESS="+os.Getenv("DOCKBENCH_STELLAR_PAYOUT_ADDRESS"),
			"DOCKBENCH_STELLAR_PAYOUT_KEY_FILE="+os.Getenv("DOCKBENCH_STELLAR_PAYOUT_KEY_FILE"))
	}
	if os.Getenv("DOCKBENCH_STELLAR_PUBLIC_FAUCET") == "1" {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_PUBLIC_FAUCET=1")
	}
	if payerFile := os.Getenv("DOCKBENCH_STELLAR_PRIVY_PAYER_FILE"); payerFile != "" {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_PRIVY_PAYER_FILE="+payerFile, "DOCKBENCH_STELLAR_STREAM=0")
		for _, name := range []string{"DOCKBENCH_STELLAR_AI_BASE_URL", "DOCKBENCH_STELLAR_AI_KEY", "DOCKBENCH_STELLAR_AI_MODEL",
			"DOCKBENCH_STELLAR_PRIVY_APP_ID", "DOCKBENCH_STELLAR_PRIVY_QA_DID"} {
			cmd.Env = append(cmd.Env, name+"="+os.Getenv(name))
		}
	}
	if did, ok := ctx.Value(stellarOwnerContext{}).(string); ok {
		if budget, ok := ctx.Value(stellarBudgetContext{}).(int64); ok {
			payer, _ := ctx.Value(stellarPayerContext{}).(string)
			cmd.Env = append(cmd.Env, fmt.Sprintf("DOCKBENCH_STELLAR_SESSION_BUDGET=%d", budget), "DOCKBENCH_STELLAR_SESSION_PAYER="+payer)
		}
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_MULTI_OWNER_PILOT=1", "DOCKBENCH_STELLAR_STREAM=0",
			"DOCKBENCH_STELLAR_PRIVY_QA_DID="+did)
		for _, name := range []string{"DOCKBENCH_STELLAR_OWNER_APP_SECRET_FILE", "DOCKBENCH_STELLAR_PRIVY_APP_ID",
			"DOCKBENCH_STELLAR_AI_BASE_URL", "DOCKBENCH_STELLAR_AI_KEY", "DOCKBENCH_STELLAR_AI_MODEL"} {
			cmd.Env = append(cmd.Env, name+"="+os.Getenv(name))
		}
	}
	if model, ok := ctx.Value(stellarInferenceModelContext{}).(string); ok && step == "infer" {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_AI_MODEL="+model)
	}
	if r.hosting {
		cmd.Env = append(cmd.Env, "DOCKBENCH_STELLAR_JOURNAL_ADDR=127.0.0.1:18187", "DOCKBENCH_STELLAR_HOSTING_METER=1")
	}
	logFile, err := os.OpenFile(filepath.Join(directory, "runner.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return nil, err
	}
	defer logFile.Close()
	cmd.Stdout, cmd.Stderr = logFile, logFile
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("Stellar %s worker: %w", step, err)
	}
	output := "workspace-stage.json"
	if step == "wallet" || step == "claim" {
		output = "faucet-status.json"
	}
	return os.ReadFile(filepath.Join(directory, output))
}

func (a *app) stellarWorkspaceSession(w http.ResponseWriter, r *http.Request, uid string) {
	if a.stellarOwners == nil {
		var allowed bool
		err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND email=$2)", uid, a.stellarRunner.email).Scan(&allowed)
		if err != nil {
			internal(w, err)
			return
		}
		if !allowed {
			problem(w, http.StatusForbidden, "This account is not enabled for the Testnet demo.")
			return
		}
	}
	state := stellarWorkspaceState{MultiOwner: a.stellarOwners != nil, Stage: "ready", Data: json.RawMessage(`{}`), OwnerConsent: os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1", ChatOnly: a.stellarRunner.chatKey != ""}
	if r.Method == http.MethodGet {
		var session string
		err := a.db.QueryRow(r.Context(), "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&session, &state.Stage, &state.Data)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			internal(w, err)
			return
		}
		state.SessionID = session
		if state.Stage == "open" {
			if a.stellarOwners != nil {
				fresh, err := refreshStellarRecovery(r.Context(), state.Data, stellarTestnetLedger)
				if err != nil {
					problem(w, 502, "Refund ledger is unavailable. Check the session again before approval.")
					return
				}
				state.Data = fresh
			}
			if data, err := os.ReadFile(filepath.Join(a.stellarRunner.root, session, "preview.json")); err == nil {
				_ = json.Unmarshal(data, &state.Preview)
			}
		}
		respond(w, 200, state)
		return
	}
	step := r.PathValue("step")
	if a.hosting != nil {
		if step == "infer" {
			problem(w, 404, "Hosting action unavailable.")
			return
		}
		if step == "start" { a.hostingRuntime(w, r, uid); return }
		if step == "close" {
			var body struct{}
			if !readJSON(w, r, &body) { return }
			ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 130*time.Second)
			defer cancel()
			if err := a.closeHosting(ctx, uid, &state); err != nil { hostingActionError(w, err); return }
			respond(w, 200, state)
			return
		}
	}
	if step == "next" && a.stellarOwners != nil {
		var body struct{ SessionID string }
		if os.Getenv("DOCKBENCH_STELLAR_OWNER_DRAIN") == "1" {
			problem(w, 409, "New sessions are paused.")
			return
		}
		if !readJSON(w, r, &body, "sessionId") {
			return
		}
		if err := a.rotateStellarSession(r.Context(), uid, body.SessionID); err != nil {
			if errors.Is(err, errStellarWorkspaceOrder) {
				problem(w, 409, "Only a settled current session can be rotated.")
				return
			}
			internal(w, err)
			return
		}
		r.Method = http.MethodGet
		a.stellarWorkspaceSession(w, r, uid)
		return
	}
	order := stellarStageOrder[step]
	if order == 0 {
		problem(w, http.StatusNotFound, "Unknown Stellar action.")
		return
	}
	if step == "infer" && a.stellarOwners != nil && r.Header.Get("Dockbench-Stellar-Channel") == "" {
		problem(w, 403, "A reserved Stellar channel is required.")
		return
	}
	if step == "infer" && a.stellarRunner.chatKey != "" {
		problem(w, http.StatusConflict, "Use the scoped local chat provider for inference in this workspace.")
		return
	}
	// Reserve the directory in a committed row before any Testnet transaction.
	// Retries and restarts reuse the same signer, journal and channel.
	if step == "open" {
		var amount int64
		if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1" {
			var consent struct {
				Network, Asset  string
				BudgetBaseUnits int64
			}
			if os.Getenv("DOCKBENCH_STELLAR_OWNER_DRAIN") == "1" {
				problem(w, 409, "New owner-funded sessions are paused.")
				return
			}
			if !readJSON(w, r, &consent, "network", "asset", "budgetBaseUnits") {
				return
			}
			amount = consent.BudgetBaseUnits
			if consent.Network != "stellar:testnet" || consent.Asset != "MOCKUSDC" ||
				(a.stellarOwners == nil && amount != stellarDemoDeposit) || (a.stellarOwners != nil && !validStellarBudget(amount)) || (a.hosting != nil && (amount < hostingMinReserve || amount > hostingReserveLimit)) {
				problem(w, 400, "Explicit consent for a permitted Stellar Testnet MOCKUSDC budget is required.")
				return
			}
		}
		if a.stellarOwners != nil {
			if err := a.reserveSessionBudget(r.Context(), uid, amount); err != nil {
				var changed *stellarBudgetChanged
				switch {
				case errors.As(err, &changed):
					respond(w, 409, map[string]any{"error": changed.Error(), "quote": changed.quote})
				case errors.Is(err, errStellarWorkspaceOrder):
					problem(w, 409, "Requested budget or wallet no longer matches. Refresh the quote.")
				case errors.Is(err, errStellarOwner):
					problem(w, 403, "Verified Stellar Testnet wallet required.")
				default:
					problem(w, 502, "Testnet wallet balance could not be reserved.")
				}
				return
			}
		} else {
			_, err := a.db.Exec(r.Context(), `INSERT INTO stellar_testnet_demo_sessions (user_id,id,stage)
			VALUES ($1,$2,'ready') ON CONFLICT (user_id) DO NOTHING`, uid, id())
			if err != nil {
				internal(w, err)
				return
			}
		}
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 130*time.Second)
	defer cancel()
	var prompt, requestKey string
	if step == "infer" && a.stellarPrivy != nil {
		var body struct{ Prompt, Model string }
		state.replayOnly = r.Header.Get("Dockbench-Stellar-Replay-Only") == "1"
		state.expectedChannel = r.Header.Get("Dockbench-Stellar-Channel")
		if state.expectedChannel != "" {
			if !readJSON(w, r, &body, "prompt", "model") {
				return
			}
			state.expectedModel = body.Model
			if a.stellarRunner.asset != "MOCKUSDC" || !stellarContractPattern.MatchString(state.expectedChannel) ||
				!stellarProviderModelAllowed(state.expectedModel, os.Getenv("DOCKBENCH_STELLAR_AI_MODEL")) {
				problem(w, 409, "The requested Stellar model, asset or channel is unavailable.")
				return
			}
		} else if !readJSON(w, r, &body, "prompt") {
			return
		}
		prompt = strings.TrimSpace(body.Prompt)
		requestKey = r.Header.Get("Idempotency-Key")
		if prompt == "" || len(prompt) > 1024 || !requestKeyPattern.MatchString(requestKey) {
			problem(w, http.StatusBadRequest, "A prompt of 1–1024 bytes and a valid idempotency key are required.")
			return
		}
	}
	err := a.advanceStellarWorkspace(ctx, uid, step, prompt, requestKey, &state)
	switch {
	case err == nil:
		if state.expectedChannel != "" {
			state.Data = state.Chat
		}
		respond(w, 200, state)
	case errors.Is(err, errStellarWorkspaceBusy), errors.Is(err, errStellarWorkspaceOrder), errors.Is(err, errStellarChatConflict):
		problem(w, http.StatusConflict, err.Error())
	default:
		log.Printf("Stellar workspace %s: %v", step, err)
		problem(w, http.StatusBadGateway, "Testnet action could not be confirmed. Retry to reconcile this session.")
	}
}

type stellarReceiptReader interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func readStellarCompletion(ctx context.Context, db stellarReceiptReader, uid, requestKey, fingerprint string, state *stellarWorkspaceState) (bool, error) {
	var savedHash string
	var saved, settled []byte
	err := db.QueryRow(ctx, `SELECT receipt.prompt_hash,receipt.evidence,settlement.evidence
		FROM stellar_testnet_completion_receipts receipt
		LEFT JOIN stellar_testnet_settlements settlement
			ON settlement.user_id=receipt.user_id AND settlement.channel=receipt.channel
		WHERE receipt.user_id=$1 AND receipt.channel=$2 AND receipt.turn_key=$3`,
		uid, state.expectedChannel, requestKey).Scan(&savedHash, &saved, &settled)
	if err == nil {
		if savedHash != fingerprint {
			return true, errStellarChatConflict
		}
		var paid stellarEvidence
		if json.Unmarshal(saved, &paid) != nil || paid.Channel != state.expectedChannel || paid.Model != state.expectedModel ||
			paid.Receipt == "" || !stellarDemoUsagePriced(paid.Usage, paid.Amount) || !paid.paymentAssetValid() || paid.Network != "stellar:testnet" {
			return true, errors.New("invalid saved Stellar completion")
		}
		if settled != nil {
			var close stellarEvidence
			if json.Unmarshal(settled, &close) != nil || !close.valid() || close.Channel != state.expectedChannel ||
				paid.FundingHash != close.FundingHash || paid.Amount > close.Amount {
				return true, errors.New("invalid saved payment or settlement")
			}
			paid.Close = close.Close
			saved, err = json.Marshal(paid)
		}
		state.Chat = saved
		return true, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return true, err
	}
	return false, nil
}

func (a *app) advanceStellarWorkspace(ctx context.Context, uid, step, prompt, requestKey string, state *stellarWorkspaceState) error {
	order := stellarStageOrder[step]
	var fingerprint string
	if step == "infer" && state.expectedChannel != "" {
		fingerprint = fmt.Sprintf("%x", sha256.Sum256([]byte(state.expectedModel+"\x00"+prompt)))
		if found, err := readStellarCompletion(ctx, a.db, uid, requestKey, fingerprint, state); found || err != nil {
			return err
		}
	}
	return pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var locked bool
		if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock(7165092)").Scan(&locked); err != nil {
			return err
		}
		if !locked {
			return errStellarWorkspaceBusy
		}
		var session string
		err := tx.QueryRow(ctx, "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&session, &state.Stage, &state.Data)
		if errors.Is(err, pgx.ErrNoRows) {
			return errStellarWorkspaceOrder
		}
		if err != nil {
			return err
		}
		state.SessionID = session
		if a.stellarOwners != nil {
			var scope stellarEvidence
			if json.Unmarshal(state.Data, &scope) != nil {
				return errors.New("invalid Stellar session budget")
			}
			if scope.BudgetBaseUnits > 0 {
				if !validStellarBudget(scope.BudgetBaseUnits) {
					return errStellarWorkspaceOrder
				}
				ctx = context.WithValue(ctx, stellarBudgetContext{}, scope.BudgetBaseUnits)
				ctx = context.WithValue(ctx, stellarPayerContext{}, scope.Payer)
			} else if step == "open" {
				return errStellarWorkspaceOrder
			}
		}
		if state.expectedChannel != "" {
			if found, err := readStellarCompletion(ctx, tx, uid, requestKey, fingerprint, state); found || err != nil {
				return err
			}
			var channel stellarEvidence
			if json.Unmarshal(state.Data, &channel) != nil || channel.Channel != state.expectedChannel {
				return errStellarWorkspaceOrder
			}
		}
		if step == "infer" && a.stellarOwners != nil {
			var live stellarEvidence
			if json.Unmarshal(state.Data, &live) != nil || live.Recovery != "" {
				return errStellarWorkspaceOrder
			}
		}
		if step == "infer" && (state.replayOnly || os.Getenv("DOCKBENCH_STELLAR_OWNER_DRAIN") == "1") {
			return errStellarWorkspaceOrder
		}
		var turn string
		if prompt != "" {
			if state.Stage != "open" && state.Stage != "infer" {
				return errStellarWorkspaceOrder
			}
			root := filepath.Join(a.stellarRunner.root, session)
			path := filepath.Join(root, "chat-input.json")
			// Existing one-prompt channels keep their original journal and retry behavior.
			if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
				source := "prompt:" + prompt
				if requestKey != "" {
					source = "key:" + requestKey
				}
				turn = fmt.Sprintf("%x", sha256.Sum256([]byte(source)))
				turnDir := filepath.Join(root, "turns", turn)
				if err := os.MkdirAll(turnDir, 0700); err != nil {
					return err
				}
				path = filepath.Join(turnDir, "chat-input.json")
			} else if err != nil {
				return err
			}
			var saved string
			if data, readErr := os.ReadFile(path); readErr == nil {
				if json.Unmarshal(data, &saved) != nil || saved != prompt {
					return errStellarChatConflict
				}
			} else if !errors.Is(readErr, os.ErrNotExist) {
				return readErr
			} else if err := saveStellarJSON(path, prompt); err != nil {
				return err
			}
		}
		if turn == "" && stellarStageOrder[state.Stage] >= order {
			state.Chat = state.Data
			return nil
		}
		unusedClose := a.stellarOwners != nil && step == "close" && state.Stage == "open"
		if unusedClose {
			var previous stellarEvidence
			if json.Unmarshal(state.Data, &previous) != nil || previous.Usage != (tokenUsage{}) || previous.Receipt != "" {
				return errStellarWorkspaceOrder
			}
		}
		if stellarStageOrder[state.Stage]+1 != order && !(turn != "" && state.Stage == "infer") && !unusedClose {
			return errStellarWorkspaceOrder
		}
		if state.expectedModel != "" {
			ctx = context.WithValue(ctx, stellarInferenceModelContext{}, state.expectedModel)
		}
		data, err := a.stellarRunner.run(ctx, session, step, turn)
		if err != nil {
			return err
		}
		var next, previous stellarEvidence
		var perPrompt json.RawMessage
		if turn != "" {
			var result struct {
				Total  json.RawMessage
				Prompt json.RawMessage
			}
			if json.Unmarshal(data, &result) != nil {
				return errors.New("Stellar worker returned an invalid chat result")
			}
			data, perPrompt = result.Total, result.Prompt
		}
		if json.Unmarshal(data, &next) != nil || json.Unmarshal(state.Data, &previous) != nil ||
			next.Asset != a.stellarRunner.asset || next.Network != "stellar:testnet" || !next.paymentAssetValid() ||
			!stellarContractPattern.MatchString(next.Channel) ||
			!stellarHashPattern.MatchString(next.FundingHash) ||
			(order > 1 && (next.Channel != previous.Channel || next.SAC != previous.SAC || next.FundingHash != previous.FundingHash)) ||
			(order == 2 && (!next.priced() || (next.Seconds > 0) != (a.hosting != nil) || next.Receipt == "" || next.Amount < previous.Amount)) {
			return errors.New("Stellar worker returned an invalid stage")
		}
		if a.stellarOwners != nil && (stellarOwnerKey(next.Payer) == nil || stellarOwnerKey(next.Recipient) == nil ||
			(order == 1 && (next.Recipient != os.Getenv("DOCKBENCH_STELLAR_PAYOUT_ADDRESS") || next.Payer != previous.Payer ||
				next.BudgetBaseUnits != previous.BudgetBaseUnits)) ||
			(order > 1 && (next.Payer != previous.Payer || next.Recipient != previous.Recipient ||
				previous.BudgetBaseUnits != next.BudgetBaseUnits))) {
			return errors.New("Stellar runner returned the wrong owner or payout address")
		}
		if turn != "" {
			var request stellarEvidence
			if json.Unmarshal(perPrompt, &request) != nil || !request.Usage.valid() ||
				!stellarDemoUsagePriced(request.Usage, request.Amount) || request.Amount > next.Amount ||
				request.Channel != next.Channel || request.FundingHash != next.FundingHash ||
				request.Asset != next.Asset || request.SAC != next.SAC || request.Receipt == "" {
				return errors.New("Stellar worker returned invalid per-prompt usage")
			}
		}
		if state.expectedChannel != "" {
			var request stellarEvidence
			if json.Unmarshal(perPrompt, &request) != nil || request.Model != state.expectedModel || request.Channel != state.expectedChannel {
				return errors.New("invalid metered Stellar receipt")
			}
			if _, err := tx.Exec(ctx, `INSERT INTO stellar_testnet_completion_receipts(user_id,channel,turn_key,prompt_hash,evidence)
				VALUES ($1,$2,$3,$4,$5)`, uid, request.Channel, requestKey, fingerprint, perPrompt); err != nil {
				return err
			}
		}
		if unusedClose && next.Recovery == "waiting-ledger" {
			if next.Amount != 0 || next.Receipt != "" || next.RefundEligibleLedger <= next.CurrentLedger ||
				next.Deposit != previous.Deposit || next.NextOperation != "refund" {
				return errors.New("invalid refund status")
			}
			public, err := json.Marshal(next)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET payload=$2 WHERE user_id=$1", uid, public)
			state.Data = public
			return err
		}
		if step == "close" {
			if unusedClose {
				if next.Recovery != "refunded" || !next.valid() {
					return errors.New("invalid owner refund receipt")
				}
			} else if !next.valid() || next.ID != previous.ID || next.Usage != previous.Usage ||
				next.Amount != previous.Amount || next.Seconds != previous.Seconds || next.HostingTariff != previous.HostingTariff || next.Receipt != previous.Receipt {
				return errors.New("Stellar settlement does not match the metered inference")
			}
			if err := linkStellarSettlement(ctx, tx, uid, next); err != nil {
				return err
			}
		}
		// Persist only the public model result and receipt fields.
		public, err := json.Marshal(next)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE stellar_testnet_demo_sessions SET stage=$2,payload=$3 WHERE user_id=$1", uid, step, public)
		state.Stage, state.Data = step, public
		state.Chat = public
		if perPrompt != nil {
			state.Chat = perPrompt
		}
		return err
	})
}
