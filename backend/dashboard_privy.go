package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type dashboardPrivyAuth struct {
	gate      *stellarPrivyGate
	appSecret string
	client    *http.Client
}

func configureDashboardPrivy(a *app) (*dashboardPrivyAuth, error) {
	if os.Getenv("DOCKBENCH_DASHBOARD_PRIVY") != "1" {
		return nil, nil
	}
	keyFile := os.Getenv("DOCKBENCH_DASHBOARD_PRIVY_VERIFICATION_KEY_FILE")
	secretFile := os.Getenv("DOCKBENCH_DASHBOARD_PRIVY_APP_SECRET_FILE")
	if a.stellarPrivy != nil || a.redis == nil || a.origin == "" || !filepath.IsAbs(keyFile) || !filepath.IsAbs(secretFile) {
		return nil, errors.New("dashboard Privy requires the main origin, Redis and private configuration")
	}
	g := &stellarPrivyGate{appID: os.Getenv("DOCKBENCH_DASHBOARD_PRIVY_APP_ID"), clientID: os.Getenv("DOCKBENCH_DASHBOARD_PRIVY_CLIENT_ID")}
	if g.appID == "" || g.clientID == "" {
		return nil, errors.New("dashboard Privy app and app client must be configured")
	}
	if _, err := loadPrivyVerificationKey(g, keyFile); err != nil {
		return nil, err
	}
	secret, err := os.ReadFile(secretFile)
	if err != nil || strings.TrimSpace(string(secret)) == "" {
		return nil, errors.New("dashboard Privy app credential unavailable")
	}
	return &dashboardPrivyAuth{gate: g, appSecret: strings.TrimSpace(string(secret)), client: &http.Client{
		Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

type dashboardPrivyProfile struct {
	ID       string `json:"id"`
	Accounts []struct {
		Type             string `json:"type"`
		Address          string `json:"address"`
		Email            string `json:"email"`
		ChainType        string `json:"chain_type"`
		ConnectorType    string `json:"connector_type"`
		WalletClientType string `json:"wallet_client_type"`
		WalletClient     string `json:"wallet_client"`
		VerifiedAt       int64  `json:"verified_at"`
		FirstVerifiedAt  int64  `json:"first_verified_at"`
		LatestVerifiedAt int64  `json:"latest_verified_at"`
	} `json:"linked_accounts"`
}

func (p *dashboardPrivyAuth) profile(ctx context.Context, did string) (dashboardPrivyProfile, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.privy.io/v1/users/"+url.PathEscape(did), nil)
	if err != nil {
		return dashboardPrivyProfile{}, err
	}
	req.SetBasicAuth(p.gate.appID, p.appSecret)
	req.Header.Set("privy-app-id", p.gate.appID)
	res, err := p.client.Do(req)
	if err != nil {
		return dashboardPrivyProfile{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return dashboardPrivyProfile{}, errors.New("Privy user lookup failed")
	}
	var profile dashboardPrivyProfile
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&profile); err != nil || profile.ID != did {
		return dashboardPrivyProfile{}, errors.New("Privy user identity mismatch")
	}
	return profile, nil
}

func (p *dashboardPrivyAuth) accountEmail(ctx context.Context, did string) (string, error) {
	profile, err := p.profile(ctx, did)
	if err != nil {
		return "", err
	}
	var googleEmail string
	externalWallet := false
	for _, account := range profile.Accounts {
		if account.VerifiedAt <= 0 && account.FirstVerifiedAt <= 0 && account.LatestVerifiedAt <= 0 {
			continue
		}
		switch account.Type {
		case "email":
			if email := validPrivyEmail(account.Address); email != "" {
				return email, nil
			}
		case "google_oauth":
			googleEmail = validPrivyEmail(account.Email)
		case "wallet":
			if account.ChainType != "ethereum" || account.ConnectorType == "embedded" ||
				account.WalletClientType == "privy" || account.WalletClient == "privy" ||
				len(account.Address) != 42 || !strings.HasPrefix(account.Address, "0x") {
				continue
			}
			if _, err := hex.DecodeString(account.Address[2:]); err == nil {
				externalWallet = true
			}
		}
	}
	if googleEmail != "" {
		return googleEmail, nil
	}
	if externalWallet {
		digest := sha256.Sum256([]byte(did))
		return hex.EncodeToString(digest[:24]) + "@wallet.dockbench.invalid", nil
	}
	return "", errors.New("supported verified Privy account unavailable")
}

func validPrivyEmail(value string) string {
	email := strings.ToLower(strings.TrimSpace(value))
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 || strings.HasSuffix(email, "@wallet.dockbench.invalid") {
		return ""
	}
	return email
}

var errPrivyAccountConflict = errors.New("dashboard account is already registered")

func (a *app) dashboardPrivySession(w http.ResponseWriter, r *http.Request, did string) {
	w.Header().Set("Cache-Control", "no-store")
	current, err := a.identity(r)
	if err != nil {
		internal(w, err)
		return
	}
	var account user
	find := "SELECT u.id,u.email,u.balance,u.balance_subcredits FROM users u JOIN dashboard_privy_identities p ON p.user_id=u.id WHERE p.did=$1"
	err = a.db.QueryRow(r.Context(), find, did).Scan(&account.ID, &account.Email, &account.Balance, &account.BalanceSubcredits)
	if err == nil {
		if current != "" && current != account.ID {
			problem(w, 409, "Sign out of the current Dockbench account before switching.")
			return
		}
		a.completeDashboardPrivyLogin(w, r, did, account)
		return
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		internal(w, err)
		return
	}
	if current != "" {
		problem(w, 409, "Use Link Privy from your signed-in account.")
		return
	}
	email, err := a.dashboardPrivy.accountEmail(r.Context(), did)
	if err != nil {
		problem(w, 403, "Sign in with a verified email, Google account, or external wallet.")
		return
	}
	err = pgx.BeginFunc(r.Context(), a.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(r.Context(), "SELECT pg_advisory_xact_lock(hashtextextended($1,109))", did); err != nil {
			return err
		}
		err := tx.QueryRow(r.Context(), find, did).Scan(&account.ID, &account.Email, &account.Balance, &account.BalanceSubcredits)
		if err == nil || !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		uid := id()
		err = tx.QueryRow(r.Context(), "INSERT INTO users(id,email,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id,email,balance,balance_subcredits", uid, email, []byte{}).Scan(&account.ID, &account.Email, &account.Balance, &account.BalanceSubcredits)
		if errors.Is(err, pgx.ErrNoRows) {
			return errPrivyAccountConflict
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(r.Context(), "INSERT INTO dashboard_privy_identities (did,user_id) VALUES ($1,$2)", did, uid)
		return err
	})
	if errors.Is(err, errPrivyAccountConflict) {
		problem(w, 409, "Sign in using your existing Dockbench method, then choose Link Privy.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	a.completeDashboardPrivyLogin(w, r, did, account)
}

func (a *app) dashboardPrivyLink(w http.ResponseWriter, r *http.Request, did string) {
	w.Header().Set("Cache-Control", "no-store")
	uid, err := a.identity(r)
	if err != nil {
		internal(w, err)
		return
	}
	if uid == "" {
		problem(w, 401, "Sign in to your existing Dockbench account before linking.")
		return
	}
	tag, err := a.db.Exec(r.Context(), "INSERT INTO dashboard_privy_identities (did,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", did, uid)
	if err != nil {
		internal(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		var same bool
		err = a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM dashboard_privy_identities WHERE did=$1 AND user_id=$2)", did, uid).Scan(&same)
		if err != nil {
			internal(w, err)
			return
		}
		if !same {
			problem(w, 409, "This Dockbench or Privy account is already linked.")
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func runDashboardPrivyOrigin(migrateOnly bool) error {
	origin := os.Getenv("DOCKBENCH_PUBLIC_ORIGIN")
	public, err := url.Parse(origin)
	if err != nil || public.Scheme != "https" || public.Hostname() == "" ||
		public.User != nil || origin != "https://"+public.Host {
		return errors.New("dashboard Privy requires the canonical HTTPS origin")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("dashboard database configuration required")
	}
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return errors.New("invalid dashboard database configuration")
	}
	defer db.Close()
	var dbName string
	if err := db.QueryRow(ctx, "SELECT current_database()").Scan(&dbName); err != nil ||
		dbName == "dockbench_stellar_testnet" {
		return errors.New("dashboard database unavailable")
	}
	if migrateOnly {
		if err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(7165091)"); err != nil {
				return err
			}
			var applied bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT FROM schema_migrations WHERE version='014.sql')").Scan(&applied); err != nil || applied {
				return err
			}
			sql, err := migrations.ReadFile("migrations/014.sql")
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sql)); err != nil {
				return err
			}
			_, err = tx.Exec(ctx, "INSERT INTO schema_migrations VALUES ('014.sql')")
			return err
		}); err != nil {
			return errors.New("dashboard Privy migration failed")
		}
		return nil
	}
	if os.Getenv("REDIS_URL") == "" {
		return errors.New("dashboard Redis configuration required")
	}
	opts, err := redis.ParseURL(os.Getenv("REDIS_URL"))
	if err != nil {
		return errors.New("invalid dashboard Redis configuration")
	}
	cache := redis.NewClient(opts)
	defer cache.Close()
	if err := cache.Ping(ctx).Err(); err != nil {
		return errors.New("dashboard Redis unavailable")
	}
	var tableReady bool
	if err := db.QueryRow(ctx, "SELECT to_regclass('dashboard_privy_identities') IS NOT NULL").Scan(&tableReady); err != nil || !tableReady {
		return errors.New("dashboard Privy identity table is not ready")
	}
	a := &app{origin: origin, db: db, redis: cache}
	a.dashboardPrivy, err = configureDashboardPrivy(a)
	if err != nil {
		return err
	}
	if a.dashboardPrivy == nil {
		return errors.New("dashboard Privy flag is required")
	}
	server := &http.Server{
		Addr: "127.0.0.1:8118", Handler: a.dashboardPrivyRoutes(public.Host),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second, WriteTimeout: 18 * time.Second,
		MaxHeaderBytes: 24 << 10,
	}
	return server.ListenAndServe()
}

func (a *app) dashboardPrivyRoutes(host string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/auth/privy/config", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawQuery == "wallet=1" {
			a.authorize(a.dashboardStellarWallet)(w, r)
			return
		}
		respond(w, 200, map[string]bool{"enabled": true})
	})
	mux.HandleFunc("POST /api/auth/privy/session", a.dashboardPrivy.gate.authenticate(a.dashboardPrivySession))
	mux.HandleFunc("POST /api/auth/privy/link", a.dashboardPrivy.gate.authenticate(a.dashboardPrivyLink))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != host {
			problem(w, 421, "Unexpected request host.")
			return
		}
		walletQuery := r.Method == http.MethodGet && r.URL.Path == "/api/auth/privy/config" && r.URL.RawQuery == "wallet=1"
		if (r.URL.RawQuery != "" && !walletQuery) || r.ContentLength != 0 {
			problem(w, 400, "Unexpected sign-in parameters.")
			return
		}
		origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
		if (origin != "" && origin != a.origin) || (site != "" && site != "same-origin" && site != "none") ||
			(r.Method == http.MethodPost && origin != a.origin) {
			problem(w, 403, "Cross-origin request denied.")
			return
		}
		if r.Method == http.MethodPost && !a.allowPublicAuth(w, r) {
			return
		}
		mux.ServeHTTP(w, r)
	})
}
