package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

//go:embed migrations/*.sql
var migrations embed.FS

const sessionTTL = 24 * time.Hour
const cookieName = "dockbench_session"

type app struct {
	db                  *pgxpool.Pool
	redis               *redis.Client
	provider            aiProvider
	groqKey             string
	workersAIKey        string
	tokenBilling        bool
	stellarOnly         bool
	stellarCatalogModel string
	aiStellar           *aiStellarGateway
	hosting             *hostingPilot
	stellarTestnet      bool
	stellarLocalHost    string
	stellarRunner       *stellarWorkspaceRunner
	stellarPrivy        *stellarPrivyGate
	stellarOwners       *stellarOwnerConfig
	stellarPublicFaucet bool
	dashboardPrivy      *dashboardPrivyAuth
	runtime             *containerRuntime
	workloads           *workloadClient
	hermes              *managedHermes
	imageAccounts       map[string]bool
	publicImages        bool
	registry            *registryClient
	imageGlobalLimit    int
	workloadTTL         time.Duration
	trustedHost         string
	staticDir           string
	origin              string
	google              *googleAuth
	supabase            *supabaseAuth
	emailCodeEnabled    bool
	turnstile           *turnstileConfig
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func parseBoundedEnvDuration(name string, fallback, minimum, maximum time.Duration) (time.Duration, error) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback, nil
	}
	value, err := time.ParseDuration(raw)
	if err != nil || value < minimum || value > maximum {
		return 0, errors.New(name + " has an invalid duration")
	}
	return value, nil
}

func main() {
	if len(os.Args) >= 2 && os.Args[1] == "hosting-entrypoint" {
		if err := runHostingEntrypoint(os.Args[2:]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "stellar-qa-consent-guard" {
		if err := runQAConsentSessionGuard(); err != nil {
			log.Fatal("isolated QA session guard unavailable")
		}
		return
	}
	if len(os.Args) == 2 && (os.Args[1] == "dashboard-privy-origin" || os.Args[1] == "dashboard-privy-migrate") {
		if err := runDashboardPrivyOrigin(os.Args[1] == "dashboard-privy-migrate"); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "stellar-import" {
		if err := importStellarSettlement(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "stellar-demo" {
		log.Fatal(runStellarDemo())
	}
	if len(os.Args) > 1 && os.Args[1] == "support-tickets" {
		if err := runSupportCLI(os.Args[2:]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 4 && os.Args[1] == "workload-probe" {
		if err := workloadProbe(os.Args[2], os.Args[3]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "workload-worker" {
		log.Fatal(runWorkloadWorker())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	privyPilot := os.Getenv("DOCKBENCH_STELLAR_PRIVY_PAYER_FILE") != "" || os.Getenv("DOCKBENCH_STELLAR_MULTI_OWNER_PILOT") == "1"
	restrictedRole := os.Getenv("DOCKBENCH_STELLAR_PRIVY_RESTRICTED_ROLE") == "1"
	if os.Getenv("DOCKBENCH_PUBLIC_ORIGIN") != "" && (os.Getenv("DATABASE_URL") == "" || (!privyPilot && os.Getenv("REDIS_URL") == "")) {
		log.Fatal("public deployment requires explicit data service configuration")
	}
	db, err := pgxpool.New(ctx, env("DATABASE_URL", "postgres://dockbench:dockbench@127.0.0.1:55432/dockbench?sslmode=disable"))
	if err != nil {
		log.Fatal("invalid database configuration")
	}
	defer db.Close()
	stellarTestnet := os.Getenv("DOCKBENCH_STELLAR_TESTNET") == "1"
	if stellarTestnet {
		if err := requireStellarTestnetDB(ctx, db); err != nil {
			log.Fatal(err)
		}
	}
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") == "1" {
		var local bool
		if err := db.QueryRow(ctx, "SELECT inet_server_addr() IS NULL").Scan(&local); err != nil || !local {
			log.Fatal("owner consent QA requires the isolated Unix socket database")
		}
	}
	var cache *redis.Client
	if !privyPilot {
		options, err := redis.ParseURL(env("REDIS_URL", "redis://127.0.0.1:56379/0"))
		if err != nil {
			log.Fatal("invalid Redis configuration")
		}
		cache = redis.NewClient(options)
		defer cache.Close()
		if err := cache.Ping(ctx).Err(); err != nil {
			log.Fatal("Redis unavailable")
		}
	}
	if len(os.Args) == 2 && os.Args[1] == "stellar-faucet-migrate" {
		if !privyPilot || !stellarTestnet || restrictedRole {
			log.Fatal("isolated owner environment required for the Faucet migration")
		}
		if err := migrate(ctx, db); err != nil {
			log.Fatal("Faucet migration failed")
		}
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "stellar-pilot-provision" {
		if !privyPilot || !stellarTestnet || restrictedRole {
			log.Fatal("isolated owner environment required for pilot provisioning")
		}
		if err := provisionStellarPilot(ctx, db, os.Getenv("DOCKBENCH_STELLAR_PRIVY_QA_UID"), os.Getenv("DOCKBENCH_STELLAR_DEMO_EMAIL"), os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if (privyPilot && !stellarTestnet) || (restrictedRole && !privyPilot) {
		log.Fatal("Privy pilot requires the isolated Testnet database")
	}
	if !restrictedRole {
		if err := migrate(ctx, db); err != nil {
			log.Fatal("database migration failed: ", err)
		}
	}
	provider, err := configuredProvider()
	if err != nil {
		log.Fatal(err)
	}
	origin := os.Getenv("DOCKBENCH_PUBLIC_ORIGIN")
	if origin != "" {
		u, err := url.Parse(origin)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || origin != "https://"+u.Host {
			log.Fatal("DOCKBENCH_PUBLIC_ORIGIN must be a canonical HTTPS origin")
		}
		if provider.endpoint != "" {
			log.Fatal("public deployments use the server-side provider catalog")
		}
	}
	supabase, err := configureSupabase(origin)
	if err != nil {
		log.Fatal(err)
	}
	turnstile, err := configureTurnstile(origin)
	if err != nil {
		log.Fatal(err)
	}
	workersAIKey := os.Getenv("DOCKBENCH_WORKERS_AI_TOKEN")
	if workersAIKey != "" && (origin == "" || len(workersAIKey) < 32) {
		log.Fatal("Workers AI requires the canonical HTTPS origin and a dedicated gateway credential")
	}
	tokenBilling := os.Getenv("DOCKBENCH_TOKEN_BILLING") == "1"
	if tokenBilling && workersAIKey == "" && !hostingGatewayEnabled() {
		log.Fatal("Token billing requires the Workers AI gateway")
	}
	a := &app{db: db, redis: cache, provider: provider, groqKey: os.Getenv("DOCKBENCH_GROQ_API_KEY"), workersAIKey: workersAIKey, tokenBilling: tokenBilling, origin: origin, supabase: supabase, turnstile: turnstile}
	a.hermes, err = configureManagedHermes(ctx, db)
	if err != nil {
		log.Fatal(err)
	}
	a.aiStellar, err = configureAIStellar(a)
	if err != nil {
		log.Fatal(err)
	}
	a.stellarTestnet = stellarTestnet
	if stellarTestnet {
		a.stellarRunner, err = configureStellarWorkspaceRunner()
		if err != nil {
			log.Fatal(err)
		}
	}
	a.stellarPublicFaucet = os.Getenv("DOCKBENCH_STELLAR_PUBLIC_FAUCET") == "1"
	if os.Getenv("DOCKBENCH_STELLAR_MULTI_OWNER_PILOT") == "1" {
		if !restrictedRole || !stellarTestnet || os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") != "1" {
			log.Fatal("multi-owner pilot requires the dedicated restricted owner consent origin")
		}
		key, err := stellarRelayKey()
		if err != nil {
			log.Fatal(err)
		}
		a.stellarOwners = &stellarOwnerConfig{relayKey: key}
	}
	a.stellarPrivy, err = configureStellarPrivy(a)
	if err != nil {
		log.Fatal(err)
	}
	a.hosting, err = configureHostingPilot(a)
	if err != nil { log.Fatal(err) }
	ownerAddr := ownerConsentAddress
	if a.hosting != nil { ownerAddr = hostingPilotAddr }
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1" &&
		(a.stellarPrivy == nil || a.stellarRunner.asset != "MOCKUSDC" ||
			os.Getenv("DOCKBENCH_API_ADDR") != ownerAddr || a.stellarPublicFaucet ||
			os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") == "1") {
		log.Fatal("owner consent requires the dedicated restricted MOCKUSDC origin")
	}
	if a.stellarPublicFaucet && (a.stellarPrivy == nil || !filepath.IsAbs(os.Getenv("DOCKBENCH_STELLAR_FAUCET_APP_SECRET_FILE"))) {
		log.Fatal("The public Faucet requires the isolated Stellar Testnet runtime")
	}
	if a.stellarPrivy != nil {
		if !restrictedRole {
			log.Fatal("Privy runtime requires the restricted Neon role")
		}
		var accountReady bool
		if a.stellarOwners == nil {
			if err := db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND email=$2)", a.stellarPrivy.uid, a.stellarRunner.email).Scan(&accountReady); err != nil || !accountReady {
				log.Fatal("isolated QA account does not match the pilot configuration")
			}
		}
	}
	if a.stellarPublicFaucet {
		var ledgerReady bool
		err := db.QueryRow(ctx, `SELECT has_table_privilege('stellar_testnet_faucet_claims', 'SELECT') AND has_table_privilege('stellar_testnet_faucet_claims', 'INSERT') AND
			has_column_privilege('stellar_testnet_faucet_claims', 'status', 'UPDATE') AND
			EXISTS (SELECT FROM stellar_testnet_faucet_claims WHERE tx_hash='790785158e1e728a30b130806a3d350f192762c5cd99f63077b568737474eb16' AND status='confirmed')`).Scan(&ledgerReady)
		if err != nil || !ledgerReady {
			log.Fatal("public Faucet claim ledger is not ready")
		}
	}
	a.stellarOnly = os.Getenv("DOCKBENCH_STELLAR_ONLY") == "1"
	a.stellarCatalogModel = env("DOCKBENCH_STELLAR_CATALOG_MODEL", os.Getenv("DOCKBENCH_AI_STELLAR_MODEL"))
	if a.stellarOnly && a.stellarCatalogModel == "" {
		log.Fatal("Stellar-only mode requires the deployed Stellar model identifier")
	}
	a.emailCodeEnabled = supabase != nil && os.Getenv("DOCKBENCH_SUPABASE_EMAIL_OTP") == "1"
	if contextName := os.Getenv("DOCKBENCH_DOCKER_CONTEXT"); contextName != "" {
		runtime, err := newContainerRuntime(ctx, contextName, os.Getenv("DOCKBENCH_TEMPLATE_IMAGE"), origin != "")
		if err != nil {
			log.Fatal("Field Notes Docker runtime: ", err)
		}
		a.runtime = runtime
	}
	a.trustedHost = os.Getenv("DOCKBENCH_TRUSTED_HOST")
	a.staticDir = os.Getenv("DOCKBENCH_STATIC_DIR")
	imageAccounts, err := loadImageAccounts(os.Getenv("DOCKBENCH_IMAGE_ACCOUNT_IDS"), os.Getenv("DOCKBENCH_IMAGE_ACCOUNT_IDS_FILE"))
	if err != nil {
		log.Fatal(err)
	}
	a.imageAccounts = imageAccounts
	a.publicImages = os.Getenv("DOCKBENCH_PUBLIC_IMAGE_DEPLOY") == "1"
	maxMB, err := parseBoundedEnvInt("DOCKBENCH_IMAGE_MAX_MB", int(defaultImageMaxBytes>>20), 1, 8192)
	if err != nil {
		log.Fatal(err)
	}
	maxLayers, err := parseBoundedEnvInt("DOCKBENCH_IMAGE_MAX_LAYERS", defaultImageMaxLayers, 1, 128)
	if err != nil {
		log.Fatal(err)
	}
	a.imageGlobalLimit, err = parseBoundedEnvInt("DOCKBENCH_IMAGE_GLOBAL_LIMIT", 4, 1, 32)
	if err != nil {
		log.Fatal(err)
	}
	a.workloadTTL, err = parseBoundedEnvDuration("DOCKBENCH_WORKLOAD_TTL", workloadTTL, 30*time.Second, 24*time.Hour)
	if err != nil {
		log.Fatal(err)
	}
	a.registry = newRegistryClient(int64(maxMB)<<20, maxLayers)
	if control := os.Getenv("DOCKBENCH_WORKLOAD_CONTROL"); control != "" {
		a.workloads, err = newWorkloadClient(control, os.Getenv("DOCKBENCH_WORKLOAD_PREVIEW"), os.Getenv("DOCKBENCH_WORKLOAD_TOKEN"), os.Getenv("DOCKBENCH_WORKLOAD_GATEWAY_TOKEN"), origin, os.Getenv("DOCKBENCH_WORKLOAD_IMAGE_ID"), a.publicImages)
		if err != nil {
			log.Fatal(err)
		}
	}

	if !privyPilot {
		go a.recoverAI()
	}
	if a.workloads != nil && a.publicImages {
		go a.runWorkloadExpiry()
	}
	apiAddr := env("DOCKBENCH_API_ADDR", "127.0.0.1:8090")
	if !validLoopbackAddress(apiAddr) {
		log.Fatal("DOCKBENCH_API_ADDR must be a loopback address")
	}
	if a.stellarTestnet && a.origin == "" {
		a.stellarLocalHost = apiAddr
	}
	server := http.Server{Addr: apiAddr, Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 75 * time.Second, IdleTimeout: 60 * time.Second}
	if a.stellarRunner != nil || (a.aiStellar != nil && a.aiStellar.requireOwnerConsent) {
		server.WriteTimeout = 145 * time.Second
	}
	log.Printf("Dockbench API listening on %s (AI %s)", server.Addr, provider.mode())
	log.Fatal(server.ListenAndServe())
}

func migrate(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(7165091)"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)"); err != nil {
			return err
		}
		entries, err := migrations.ReadDir("migrations")
		if err != nil {
			return err
		}
		for _, entry := range entries {
			var applied bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version=$1)", entry.Name()).Scan(&applied); err != nil {
				return err
			}
			if applied {
				continue
			}
			sql, err := migrations.ReadFile("migrations/" + entry.Name())
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sql)); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "INSERT INTO schema_migrations VALUES ($1)", entry.Name()); err != nil {
				return err
			}
		}
		return nil
	})
}

func id() string {
	var bytes [24]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(bytes[:])
}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

func problem(w http.ResponseWriter, status int, message string, code ...string) {
	body := map[string]string{"error": message}
	if len(code) > 0 {
		body["code"] = code[0]
	}
	respond(w, status, body)
}

func internal(w http.ResponseWriter, err error) {
	log.Printf("request failed: %v", err)
	problem(w, 500, "Please try again.")
}

func readJSON(w http.ResponseWriter, r *http.Request, out any, keys ...string) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		problem(w, 415, "Expected application/json.")
		return false
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	valid := func() bool {
		start, err := decoder.Token()
		if err != nil || start != json.Delim('{') {
			return false
		}
		fields := make(map[string]json.RawMessage)
		for decoder.More() {
			token, err := decoder.Token()
			if err != nil {
				return false
			}
			key, ok := token.(string)
			if !ok || fields[key] != nil {
				return false
			}
			var value json.RawMessage
			if decoder.Decode(&value) != nil || string(value) == "null" {
				return false
			}
			fields[key] = value
		}
		if end, err := decoder.Token(); err != nil || end != json.Delim('}') {
			return false
		}
		if _, err := decoder.Token(); err != io.EOF {
			return false
		}
		allowed := 0
		for _, key := range keys {
			name, optional := strings.CutSuffix(key, "?")
			if fields[name] != nil {
				allowed++
			} else if !optional {
				return false
			}
		}
		if len(fields) != allowed {
			return false
		}
		data, err := json.Marshal(fields)
		return err == nil && json.Unmarshal(data, out) == nil
	}
	if !valid() {
		problem(w, 400, "Invalid JSON body.")
		return false
	}
	return true
}

func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", a.health)
	mux.HandleFunc("GET /api/session", a.session)
	mux.HandleFunc("POST /api/register", a.register)
	mux.HandleFunc("POST /api/login", a.login)
	mux.HandleFunc("POST /api/logout", a.logout)
	mux.HandleFunc("GET /api/beta-waitlist/{feature}", a.authorize(a.betaWaitlist))
	mux.HandleFunc("POST /api/beta-waitlist/{feature}", a.authorize(a.betaWaitlist))
	mux.HandleFunc("GET /api/support/tickets", a.authorize(a.listSupportTickets))
	mux.HandleFunc("POST /api/support/tickets", a.authorize(a.createSupportTicket))
	mux.HandleFunc("GET /api/support/tickets/{id}", a.authorize(a.getSupportTicket))
	if !a.stellarOnly {
		mux.HandleFunc("GET /api/transactions", a.authorize(a.transactions))
	}
	if a.stellarPrivy != nil {
		mux.HandleFunc("GET /api/stellar-qa/session", a.authorizeStellarPilot(a.stellarWorkspaceSession))
		mux.HandleFunc("POST /api/stellar-qa/session/{step}", a.authorizeStellarPilot(a.stellarWorkspaceSession))
		mux.HandleFunc("GET /api/stellar-qa/settlements", a.authorizeStellarPilot(a.stellarSettlements))
		if a.hosting != nil { mux.HandleFunc("GET /api/stellar-qa/session/runtime", a.authorizeStellarPilot(a.hostingRuntime)) }
		if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1" {
			mux.HandleFunc("GET /api/stellar-qa/session/quote", a.authorizeStellarPilot(a.stellarQuote))
			mux.HandleFunc("GET /api/stellar-qa/session/consent", a.authorizeStellarPilot(a.stellarOwnerConsent))
			mux.HandleFunc("POST /api/stellar-qa/session/consent", a.authorizeStellarPilot(a.stellarOwnerConsent))
		} else if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") == "1" {
			// The isolated signing trial has no Faucet route.
		} else if a.stellarPublicFaucet {
			mux.HandleFunc("GET /api/stellar-qa/faucet", a.stellarPrivy.authenticate(a.publicStellarFaucet))
			mux.HandleFunc("POST /api/stellar-qa/faucet", a.stellarPrivy.authenticate(a.publicStellarFaucet))
		} else {
			mux.HandleFunc("GET /api/stellar-qa/faucet", a.stellarPrivy.authorize(a.stellarFaucet))
			mux.HandleFunc("POST /api/stellar-qa/faucet", a.stellarPrivy.authorize(a.stellarFaucet))
		}
	} else if a.stellarTestnet {
		mux.HandleFunc("GET /api/stellar/settlements", a.authorize(a.stellarSettlements))
		if a.stellarRunner != nil {
			mux.HandleFunc("GET /api/stellar/session", a.authorize(a.stellarWorkspaceSession))
			mux.HandleFunc("POST /api/stellar/session/{step}", a.authorize(a.stellarWorkspaceSession))
		}
	}
	if !a.stellarOnly {
		mux.HandleFunc("POST /api/topups", a.authorize(a.topup))
		mux.HandleFunc("POST /api/topups/{id}/confirm", a.authorize(a.confirm))
		mux.HandleFunc("POST /api/ai/chat", a.authorize(a.chat))
	}
	mux.HandleFunc("GET /api/deployments", a.authorize(a.deployments))
	mux.HandleFunc("GET /api/apps/hermes", a.authorize(a.managedHermesStatus))
	mux.HandleFunc("POST /api/apps/hermes/{action}", a.authorize(a.managedHermesControl))
	if !a.stellarOnly {
		mux.HandleFunc("POST /api/deployments", a.authorize(a.deploy))
		mux.HandleFunc("POST /api/deployments/image", a.authorize(a.deployImage))
	}
	mux.HandleFunc("POST /api/deployments/{id}/stop", a.authorize(a.stop))
	mux.HandleFunc("GET /api/deployments/{id}/preview", a.authorize(a.preview))
	mux.HandleFunc("GET /api/ai/keys", a.authorize(a.listAPIKeys))
	mux.HandleFunc("POST /api/ai/keys", a.authorize(a.createAPIKey))
	mux.HandleFunc("POST /api/ai/keys/{id}/edit", a.authorize(a.editAPIKey))
	mux.HandleFunc("POST /api/ai/keys/{id}/revoke", a.authorize(a.revokeAPIKey))
	mux.HandleFunc("GET /api/ai/usage", a.authorize(a.aiUsage))
	registerStellarGateway(mux, a)
	mux.HandleFunc("POST /api/ai/playground", a.completionRoute("playground", a.authorize(a.workspaceCompletion("playground"))))
	mux.HandleFunc("GET /v1/models", a.authorizeAPI(a.listV1Models))
	if !a.stellarOnly && a.stellarRunner != nil && a.stellarRunner.chatKey != "" {
		mux.HandleFunc("POST /v1/chat/completions", a.stellarChatCompletion)
		mux.HandleFunc("POST /v1/responses", a.stellarChatCompletion)
		mux.HandleFunc("POST /v1/messages", a.stellarChatCompletion)
	} else {
		mux.HandleFunc("POST /v1/chat/completions", a.completionRoute("api", a.authorizeAPI(a.workspaceCompletion("api"))))
	}
	if a.google != nil {
		mux.HandleFunc("GET /api/auth/google/start", a.googleStart)
		mux.HandleFunc("GET "+googleCallbackPath, a.googleCallback)
	}
	if a.supabase != nil {
		mux.HandleFunc("GET "+supabaseStartPath, a.supabaseStart)
		mux.HandleFunc("GET "+supabaseCallbackPath, a.supabaseCallback)
	}
	if a.emailCodeEnabled {
		mux.HandleFunc("POST "+emailCodeStartPath, a.startEmailCode)
		mux.HandleFunc("POST "+emailCodeVerifyPath, a.verifyEmailCode)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if a.aiStellar != nil && a.aiStellar.hosting && r.URL.Path != "/api/health" &&
			!strings.HasPrefix(r.URL.Path, "/api/hosting/stellar/") {
			problem(w, http.StatusNotFound, "Not found.")
			return
		}
		if a.trustedHost != "" && a.origin != "" && r.Host == a.trustedHost {
			r = r.Clone(r.Context())
			r.Host = strings.TrimPrefix(a.origin, "https://")
		}
		localHost := r.Host == "127.0.0.1:8090" || r.Host == "127.0.0.1:4173" ||
			(a.stellarLocalHost != "" && r.Host == a.stellarLocalHost)
		if (a.origin == "" && !localHost) || (a.origin != "" && "https://"+r.Host != a.origin) {
			log.Printf("unexpected host %q path %q", r.Host, r.URL.Path)
			problem(w, 403, "Unexpected host.")
			return
		}
		site := r.Header.Get("Sec-Fetch-Site")
		origin := r.Header.Get("Origin")
		localOrigin := origin == "http://127.0.0.1:4173" || origin == "http://127.0.0.1:8090" ||
			(a.stellarLocalHost != "" && origin == "http://"+a.stellarLocalHost)
		callback := r.Method == http.MethodGet && ((a.google != nil && r.URL.EscapedPath() == googleCallbackPath) || (a.supabase != nil && r.URL.EscapedPath() == supabaseCallbackPath))
		if (!callback && site != "" && site != "same-origin" && site != "none") ||
			(origin != "" && ((a.origin != "" && origin != a.origin) || (a.origin == "" && !localOrigin))) {
			problem(w, 403, "Cross-origin request denied.")
			return
		}
		isStellarAdapter := a.stellarRunner != nil && a.stellarRunner.chatKey != "" &&
			(r.URL.Path == "/v1/responses" || r.URL.Path == "/v1/messages")
		if r.Method == http.MethodPost && origin == "" && r.URL.Path != "/v1/chat/completions" && !isStellarAdapter {
			problem(w, 403, "Request origin required.")
			return
		}
		if a.stellarPrivy != nil && !strings.HasPrefix(r.URL.Path, "/api/stellar-qa/") {
			if (r.URL.Path == "/pay-per-token/" || strings.HasPrefix(r.URL.Path, "/pay-per-token/assets/")) && a.serveStatic(w, r) {
				return
			}
			problem(w, 404, "Not found.")
			return
		}
		if a.serveStatic(w, r) {
			return
		}
		switch r.URL.Path {
		case "/api/register", "/api/login", "/api/auth/google/start", supabaseStartPath, emailCodeStartPath, emailCodeVerifyPath:
			if a.origin != "" && !a.allowPublicAuth(w, r) {
				return
			}
		}
		handler, pattern := mux.Handler(r)
		if pattern == "" {
			if handler != nil && (strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/v1/")) {
				for _, method := range []string{"GET", "POST"} {
					probe := r.Clone(r.Context())
					probe.Method = method
					if _, match := mux.Handler(probe); match != "" {
						w.Header().Add("Allow", method)
					}
				}
				if w.Header().Get("Allow") != "" {
					problem(w, 405, "Method not allowed.")
					return
				}
			}
			problem(w, 404, "Not found.")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (a *app) allowPublicAuth(w http.ResponseWriter, r *http.Request) bool {
	// The API binds to loopback. The dedicated reverse proxy replaces
	// incoming forwarding headers and sends the direct client address.
	client := net.ParseIP(r.Header.Get("X-Forwarded-For"))
	if client == nil {
		problem(w, 403, "Client address unavailable.")
		return false
	}
	bucket := time.Now().UTC().Truncate(time.Minute).Format(time.RFC3339)
	key := "dockbench:auth:" + bucket + ":" + client.String()
	globalKey := "dockbench:auth:" + bucket
	var count, global *redis.IntCmd
	_, err := a.redis.TxPipelined(r.Context(), func(p redis.Pipeliner) error {
		count = p.Incr(r.Context(), key)
		global = p.Incr(r.Context(), globalKey)
		p.Expire(r.Context(), key, 2*time.Minute)
		p.Expire(r.Context(), globalKey, 2*time.Minute)
		return nil
	})
	if err != nil {
		internal(w, err)
		return false
	}
	if count.Val() > 10 || global.Val() > 40 {
		problem(w, 429, "Too many sign-in attempts. Try again shortly.")
		return false
	}
	return true
}

func (a *app) health(w http.ResponseWriter, r *http.Request) {
	if err := errors.Join(a.db.Ping(r.Context()), a.redis.Ping(r.Context()).Err()); err != nil {
		problem(w, 503, "Data services unavailable.")
		return
	}
	respond(w, 200, map[string]string{"status": "ok"})
}
