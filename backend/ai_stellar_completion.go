package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const stellarPaymentRoute = "stellar-testnet-mockusdc"

type aiStellarGateway struct {
	multiOwner          bool
	hosting             bool
	hostingAudience     hostingAudience
	recipient, relayKey string
	pilotURL            string
	gate                *stellarPrivyGate
	client              *http.Client
	origin              string
	model               string
	acceptNew           bool
	requireOwnerConsent bool
}

func configureAIStellar(a *app) (*aiStellarGateway, error) {
	if os.Getenv("DOCKBENCH_AI_STELLAR") != "1" {
		return nil, nil
	}
	model := os.Getenv("DOCKBENCH_AI_STELLAR_MODEL")
	key := os.Getenv("DOCKBENCH_AI_STELLAR_VERIFICATION_KEY_FILE")
	g := &stellarPrivyGate{appID: os.Getenv("DOCKBENCH_AI_STELLAR_APP_ID"), clientID: os.Getenv("DOCKBENCH_AI_STELLAR_CLIENT_ID")}
	if !a.tokenBilling || a.origin == "" || a.stellarPrivy != nil || model == "" ||
		g.appID == "" || g.clientID == "" || !filepath.IsAbs(key) {
		return nil, errors.New("invalid AI Stellar gateway configuration")
	}
	if _, err := loadPrivyVerificationKey(g, key); err != nil {
		return nil, err
	}
	qa := os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") == "1"
	if !qa && os.Getenv("DOCKBENCH_AI_STELLAR_OWNER_PILOT") != "1" {
		return nil, errors.New("AI Stellar gateway requires the dedicated owner-consent pilot")
	}
	multi := os.Getenv("DOCKBENCH_AI_STELLAR_MULTI_OWNER") == "1"
	var relay, recipient string
	if multi {
		var err error
		relay, err = stellarRelayKey()
		recipient = os.Getenv("DOCKBENCH_STELLAR_PAYOUT_ADDRESS")
		if err != nil || stellarOwnerKey(recipient) == nil || qa {
			return nil, errors.New("multi-owner gateway requires private relay and canonical payout pin")
		}
	}
	pilotURL := "http://" + ownerConsentAddress
	hosting := hostingGatewayEnabled()
	var audience hostingAudience
	if hosting {
		if !multi {
			return nil, errors.New("hosting gateway requires the multi-owner private relay")
		}
		var err error
		audience, err = configureHostingAudience(os.Getenv("DOCKBENCH_HOSTING_CANARY_OWNER"), os.Getenv("DOCKBENCH_HOSTING_ALL_ACCOUNTS"))
		if err != nil {
			return nil, err
		}
		pilotURL = "http://" + hostingPilotAddr
	}
	return &aiStellarGateway{gate: g, model: model, hosting: hosting, hostingAudience: audience, origin: a.origin, pilotURL: pilotURL, multiOwner: multi, relayKey: relay, recipient: recipient,
		acceptNew:           qa || os.Getenv("DOCKBENCH_AI_STELLAR_ACCEPT_NEW") == "1",
		requireOwnerConsent: !qa, client: &http.Client{
			Timeout:       58 * time.Second,
			Transport:     &http.Transport{},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		}}, nil
}

func (g *aiStellarGateway) pilot(ctx context.Context, request *http.Request, method, path, key, channel string, body []byte, out any) error {
	upstream, err := http.NewRequestWithContext(ctx, method, g.pilotURL+"/api/stellar-qa/session"+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	upstream.Host = strings.TrimPrefix(g.origin, "https://")
	upstream.Header.Set("Authorization", request.Header.Get("Authorization"))
	upstream.Header.Set("Origin", g.origin)
	g.setOwnerRelay(upstream, request.Context())
	if key != "" {
		upstream.Header.Set("Content-Type", "application/json")
		upstream.Header.Set("Idempotency-Key", key)
		upstream.Header.Set("Dockbench-Stellar-Channel", channel)
		if !g.acceptNew {
			upstream.Header.Set("Dockbench-Stellar-Replay-Only", "1")
		}
	}
	response, err := g.client.Do(upstream)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case 200:
		return json.NewDecoder(io.LimitReader(response.Body, 256<<10)).Decode(out)
	case 401, 403:
		return errStellarOwner
	case 409:
		return errStellarWorkspaceOrder
	default:
		return errors.New("Stellar pilot unavailable")
	}
}

type stellarRelayOwner struct{}

func (g *aiStellarGateway) setOwnerRelay(r *http.Request, ctx context.Context) {
	if !g.multiOwner {
		return
	}
	uid, _ := ctx.Value(stellarRelayOwner{}).(string)
	r.Header.Set("Dockbench-Stellar-Owner", uid)
	r.Header.Set("Dockbench-Stellar-Relay", g.relayKey)
}

func (g *aiStellarGateway) ownerPilot(ctx context.Context, r *http.Request) error {
	var state stellarWorkspaceState
	if err := g.pilot(ctx, r, http.MethodGet, "", "", "", nil, &state); err != nil {
		return err
	}
	if !state.OwnerConsent || (g.multiOwner && !state.MultiOwner) {
		return errors.New("dedicated owner consent pilot unavailable")
	}
	return nil
}

var errStellarOwner = errors.New("Stellar owner binding unavailable")
var errStellarDailyLimit = errors.New("daily Stellar reservation limit reached")
var errAIPaymentConflict = errors.New("request key belongs to a different payment, owner, channel, or payload")

func (a *app) stellarReservation(ctx context.Context, uid, did, key, fingerprint, channel string) (string, error) {
	var bound string
	err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		var owner string
		if err := tx.QueryRow(ctx, "SELECT id FROM users WHERE id=$1 FOR UPDATE", uid).Scan(&owner); err != nil {
			return err
		}
		var binding string
		err := tx.QueryRow(ctx, "SELECT did FROM dashboard_privy_identities WHERE user_id=$1 FOR SHARE", uid).Scan(&binding)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && binding != did) {
			return errStellarOwner
		}
		if err != nil {
			return err
		}
		var savedDID, savedHash string
		err = tx.QueryRow(ctx, "SELECT did,channel,fingerprint FROM ai_stellar_requests WHERE user_id=$1 AND request_key=$2", uid, key).Scan(&savedDID, &bound, &savedHash)
		if err == nil {
			if savedDID != did || savedHash != fingerprint || (channel != "" && bound != channel) {
				return errAIPaymentConflict
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var credit bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM ai_requests WHERE user_id=$1 AND request_key=$2)", uid, key).Scan(&credit); err != nil {
			return err
		}
		if credit {
			return errAIPaymentConflict
		}
		if channel == "" {
			return nil
		}
		if a.aiStellar != nil && a.aiStellar.multiOwner {
			var count int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM ai_stellar_requests WHERE user_id=$1 AND created_at>now()-interval '24 hours'", uid).Scan(&count); err != nil {
				return err
			}
			if count >= 32 {
				return errStellarDailyLimit
			}
		}
		bound = channel
		account, _ := ctx.Value(stellarAPIAccountContext{}).(stellarAPIAccount)
		_, err = tx.Exec(ctx, `INSERT INTO ai_stellar_requests(user_id,request_key,did,channel,fingerprint,api_key_id)
			VALUES ($1,$2,$3,$4,$5,NULLIF($6,''))`, uid, key, did, channel, fingerprint, account.keyID)
		return err
	})
	return bound, err
}

type stellarAPIAccount struct {
	userID string
	keyID string
}

type stellarAPIAccountContext struct{}

func (a *app) completeStellarWithAPIKey(w http.ResponseWriter, r *http.Request) {
	a.authorizeAPI(func(w http.ResponseWriter, r *http.Request, userID string) {
		access, _ := r.Context().Value(apiKeyContextKey{}).(apiKeyAccess)
		var legacyLimit *int64
		if err := a.db.QueryRow(r.Context(), `SELECT budget_subcredits FROM ai_api_keys WHERE id=$1 AND user_id=$2`, access.ID, userID).Scan(&legacyLimit); err != nil {
			openAIError(w, 503, "service_unavailable", "API key settings are unavailable.")
			return
		}
		if legacyLimit != nil {
			openAIError(w, 409, "stellar_key_requires_update", "Clear the legacy key limit or create a new key before using a Stellar channel.")
			return
		}
		token := strings.TrimSpace(r.Header.Get("Dockbench-Privy-Token"))
		if token == "" {
			openAIError(w, 401, "stellar_owner_required", "Provide a current Privy session token for the funded Stellar channel.")
			return
		}
		request := r.Clone(context.WithValue(r.Context(), stellarAPIAccountContext{}, stellarAPIAccount{userID: userID, keyID: access.ID}))
		request.Header.Set("Authorization", "Bearer "+token)
		request.Header.Del("Dockbench-Privy-Token")
		a.aiStellar.gate.authenticate(func(w http.ResponseWriter, request *http.Request, did string) {
			a.completeStellar(w, request, did, "api")
		})(w, request)
	})(w, r)
}

func (a *app) completionRoute(source string, credit http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.Header.Get("Dockbench-Payment") {
		case "", "sandbox-credit":
			if a.stellarOnly {
				openAIError(w, 402, "stellar_payment_required", "Use a funded Stellar Testnet channel.")
				return
			}
			credit(w, r)
		case stellarPaymentRoute:
			if a.aiStellar == nil {
				openAIError(w, 503, "payment_unavailable", "Stellar Testnet payment is unavailable.")
				return
			}
			if source == "api" && a.stellarOnly {
				a.completeStellarWithAPIKey(w, r)
				return
			}
			a.aiStellar.gate.authenticate(func(w http.ResponseWriter, r *http.Request, did string) {
				a.completeStellar(w, r, did, source)
			})(w, r)
		default:
			openAIError(w, 400, "invalid_payment_method", "Unsupported payment method.")
		}
	}
}

func (a *app) completeStellar(w http.ResponseWriter, r *http.Request, did, source string) {
	fail := func(err error) {
		switch {
		case errors.Is(err, errStellarDailyLimit):
			openAIError(w, 429, "stellar_daily_limit", "Daily Stellar Testnet request limit reached.")
		case errors.Is(err, errStellarOwner):
			openAIError(w, 403, "stellar_owner_required", "The authenticated dashboard owner and the authorized Stellar session must match.")
		case errors.Is(err, errAIPaymentConflict):
			openAIError(w, 409, "payment_request_conflict", "The request key is already bound to another payment or payload.")
		case errors.Is(err, errStellarWorkspaceOrder):
			openAIError(w, 409, "stellar_session_unavailable", "Open the authorized Testnet session or retry the existing request to reconcile it.")
		default:
			openAIError(w, 502, "stellar_unconfirmed", "Stellar completion is unconfirmed. Retry with the same request key.")
		}
	}
	var uid string
	err := a.db.QueryRow(r.Context(), "SELECT user_id FROM dashboard_privy_identities WHERE did=$1", did).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(errStellarOwner)
		return
	}
	if err != nil {
		fail(err)
		return
	}
	apiAccount, usesKey := r.Context().Value(stellarAPIAccountContext{}).(stellarAPIAccount)
	if usesKey && apiAccount.userID != uid {
		fail(errStellarOwner)
		return
	}
	if source == "playground" {
		account, err := a.identity(r)
		if err != nil {
			fail(err)
			return
		}
		if account != uid {
			fail(errStellarOwner)
			return
		}
	}
	r = r.WithContext(context.WithValue(r.Context(), stellarRelayOwner{}, uid))
	input, ok := decodeCompletionInput(w, r)
	key := r.Header.Get("Idempotency-Key")
	if !ok || len(input.Messages) != 1 || len(input.Messages[0].Content) > 1024 || !requestKeyPattern.MatchString(key) {
		openAIError(w, 400, "invalid_request", "Use the enabled Stellar model, one text prompt up to 1024 bytes, and an idempotency key.")
		return
	}
	modelID := publicAIModelID(a.aiStellar.model)
	model, available := a.resolveStellarCatalogModel(input.Model)
	if a.stellarOnly || available {
		if !available {
			openAIError(w, 404, "model_not_found", "Choose a model enabled for Stellar Testnet.")
			return
		}
		access, _ := r.Context().Value(apiKeyContextKey{}).(apiKeyAccess)
		if usesKey && !access.allows(model.ID) {
			openAIError(w, 404, "model_not_found", "This API key does not have access to the Stellar model.")
			return
		}
		modelID = publicAIModelID(model.ID)
		input.Model = model.Model
	} else {
		if input.Model != a.aiStellar.model && input.Model != modelID {
			openAIError(w, 400, "invalid_request", "Choose the enabled Stellar Testnet model.")
			return
		}
		input.Model = a.aiStellar.model
	}
	prompt := strings.TrimSpace(input.Messages[0].Content)
	fingerprint := input.Model + "\x00" + prompt
	if usesKey {
		fingerprint = apiAccount.keyID + "\x00" + fingerprint
	}
	sum := fmt.Sprintf("%x", sha256.Sum256([]byte(fingerprint)))
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 65*time.Second)
	defer cancel()
	if a.aiStellar.requireOwnerConsent {
		if err := a.aiStellar.ownerPilot(ctx, r); err != nil {
			fail(err)
			return
		}
	}
	channel, err := a.stellarReservation(ctx, uid, did, key, sum, "")
	if err == nil && channel == "" && !a.aiStellar.acceptNew {
		openAIError(w, 503, "stellar_replay_only", "New Stellar Testnet reservations are paused.")
		return
	}
	if err == nil && channel == "" {
		var state stellarWorkspaceState
		err = a.aiStellar.pilot(ctx, r, http.MethodGet, "", "", "", nil, &state)
		if err == nil {
			var evidence stellarEvidence
			if (state.Stage != "open" && state.Stage != "infer") || (a.aiStellar.requireOwnerConsent && !state.OwnerConsent) ||
				json.Unmarshal(state.Data, &evidence) != nil || evidence.Asset != "MOCKUSDC" ||
				evidence.Network != "stellar:testnet" || !evidence.paymentAssetValid() ||
				!stellarContractPattern.MatchString(evidence.Channel) {
				err = errStellarWorkspaceOrder
			} else {
				channel, err = a.stellarReservation(ctx, uid, did, key, sum, evidence.Channel)
			}
		}
	}
	if err != nil {
		fail(err)
		return
	}
	body, _ := json.Marshal(map[string]string{"prompt": prompt, "model": input.Model})
	var state stellarWorkspaceState
	if err = a.aiStellar.pilot(ctx, r, http.MethodPost, "/infer", key, channel, body, &state); err != nil {
		fail(err)
		return
	}
	var proof stellarEvidence
	if (a.aiStellar.requireOwnerConsent && !state.OwnerConsent) || json.Unmarshal(state.Data, &proof) != nil || proof.Model != input.Model || proof.Channel != channel ||
		proof.Network != "stellar:testnet" || proof.Asset != "MOCKUSDC" || !proof.paymentAssetValid() ||
		proof.Receipt == "" || proof.Reply == "" || !stellarHashPattern.MatchString(proof.FundingHash) || !stellarDemoUsagePriced(proof.Usage, proof.Amount) {
		fail(errors.New("invalid payment evidence"))
		return
	}
	w.Header().Set("Dockbench-Payment", stellarPaymentRoute)
	w.Header().Set("Dockbench-Stellar-Receipt", proof.Receipt)
	if stellarHashPattern.MatchString(proof.Close) {
		w.Header().Set("Dockbench-Stellar-Settlement", proof.Close)
	}
	var created time.Time
	if err := a.db.QueryRow(ctx, `UPDATE ai_stellar_requests SET api_key_id=NULLIF($3,''), model=$4,
		input_tokens=$5, output_tokens=$6, amount_base_units=$7
		WHERE user_id=$1 AND request_key=$2 RETURNING created_at`, uid, key, apiAccount.keyID, modelID,
		proof.Usage.Input, proof.Usage.Output, proof.Amount).Scan(&created); err != nil {
		fail(err)
		return
	}
	finish := "stop"
	if proof.FinishReason == "length" {
		finish = "length"
	}
	result := completionResponse(tokenReply{ID: proof.ID, Created: created, Model: aiModel{ID: modelID}, Reply: proof.Reply, FinishReason: finish, Usage: proof.Usage})
	result["dockbench_payment"] = map[string]any{"method": stellarPaymentRoute, "network": proof.Network, "asset": proof.Asset,
		"amountBaseUnits": proof.Amount, "decimals": proof.Decimals, "receipt": proof.Receipt, "channel": proof.Channel, "closeHash": proof.Close}
	respond(w, 200, result)
}

// Browser consent uses the same site session plus Privy identity before reaching
// the distinct Stellar origin. It never forwards the dashboard cookie.
func (a *app) stellarBrowserSession(path string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		g := a.aiStellar
		if g == nil || !g.requireOwnerConsent {
			problem(w, 503, "Stellar owner consent is unavailable.")
			return
		}
		if r.URL.RawQuery != "" && path != "/settlements" {
			problem(w, 400, "Unexpected request parameters.")
			return
		}
		if (path == "/open" || path == "/next" || path == "/start") && !g.acceptNew {
			problem(w, 409, "New Stellar reservations are paused.")
			return
		}
		g.gate.authenticate(func(w http.ResponseWriter, r *http.Request, did string) {
			uid, err := a.identity(r)
			if err != nil {
				internal(w, err)
				return
			}
			if uid == "" {
				problem(w, 401, "Dashboard sign-in required.")
				return
			}
			if g.hosting && !g.hostingAudience.allows(uid) {
				problem(w, 404, "Hosting is unavailable.")
				return
			}
			var owner bool
			err = a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT FROM dashboard_privy_identities WHERE user_id=$1 AND did=$2)", uid, did).Scan(&owner)
			if err != nil {
				internal(w, err)
				return
			}
			if !owner {
				problem(w, 403, "Dashboard and Privy identities do not match.")
				return
			}
			r = r.WithContext(context.WithValue(r.Context(), stellarRelayOwner{}, uid))
			payload, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
			if err != nil || (r.Method == http.MethodGet && len(payload) != 0) {
				problem(w, 400, "Invalid consent request body.")
				return
			}
			ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 135*time.Second)
			defer cancel()
			if err := g.ownerPilot(ctx, r); err != nil {
				if errors.Is(err, errStellarOwner) {
					problem(w, 403, "The authorized Stellar session does not match.")
				} else {
					problem(w, 502, "Dedicated owner consent origin unavailable.")
				}
				return
			}
			target := "/api/stellar-qa/session" + path
			if path == "/settlements" {
				target = "/api/stellar-qa/settlements"
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
			}
			upstream, err := http.NewRequestWithContext(ctx, r.Method, g.pilotURL+target, bytes.NewReader(payload))
			if err != nil {
				problem(w, 502, "Stellar session unavailable.")
				return
			}
			upstream.Host = strings.TrimPrefix(g.origin, "https://")
			upstream.Header.Set("Authorization", r.Header.Get("Authorization"))
			upstream.Header.Set("Origin", g.origin)
			upstream.Header.Set("Content-Type", "application/json")
			g.setOwnerRelay(upstream, r.Context())
			client := *g.client
			client.Timeout = 130 * time.Second
			res, err := client.Do(upstream)
			if err != nil {
				problem(w, 502, "Stellar session status is unconfirmed. Check the session before retrying.")
				return
			}
			defer res.Body.Close()
			if res.StatusCode == 202 {
				w.WriteHeader(202)
				return
			}
			result, err := io.ReadAll(io.LimitReader(res.Body, 512<<10))
			if err != nil || !json.Valid(result) {
				problem(w, 502, "Stellar session unavailable.")
				return
			}
			respond(w, res.StatusCode, json.RawMessage(result))
		})(w, r)
	}
}
