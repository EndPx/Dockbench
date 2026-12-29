package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type privyFixtureTransport func(*http.Request) (*http.Response, error)

func (run privyFixtureTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return run(req)
}

func TestDashboardPrivyLifecycle(t *testing.T) {
	dsn := os.Getenv("DOCKBENCH_FAUCET_TEST_DB")
	socket := os.Getenv("DOCKBENCH_PRIVY_TEST_REDIS_SOCKET")
	if dsn == "" || socket == "" {
		t.Skip("disposable PostgreSQL and Redis required")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	if err := db.QueryRow(ctx, "SELECT current_database()").Scan(&name); err != nil || name != "dockbench_item109_fixture" {
		t.Fatal("unexpected fixture database", err)
	}
	if err := migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	cache := redis.NewClient(&redis.Options{Network: "unix", Addr: socket, Protocol: 2})
	defer cache.Close()
	auth := &dashboardPrivyAuth{gate: &stellarPrivyGate{appID: "fixture"}, appSecret: "fixture"}
	auth.client = &http.Client{Transport: privyFixtureTransport(func(req *http.Request) (*http.Response, error) {
		did := strings.TrimPrefix(req.URL.Path, "/v1/users/")
		email := map[string]string{
			"did:privy:new": "new@example.invalid", "did:privy:legacy": "legacy@example.invalid",
			"did:privy:other": "other@example.invalid",
		}[did]
		payload := fmt.Sprintf(`{"id":%q,"linked_accounts":[{"type":"email","address":%q,"verified_at":42}]}`, did, email)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(payload))}, nil
	})}
	a := &app{db: db, redis: cache, dashboardPrivy: auth, origin: "https://fixture.invalid"}
	if _, err := db.Exec(ctx, "INSERT INTO users(id,email,password_hash,balance) VALUES ($1,$2,$3,5)", "legacy-fixture", "legacy@example.invalid", []byte{}); err != nil {
		t.Fatal(err)
	}
	req := func(method string, cookie *http.Cookie) *http.Request {
		r := httptest.NewRequest(method, "/api/session", nil)
		if cookie != nil {
			r.AddCookie(cookie)
		}
		return r
	}
	signIn := func(did string, cookie *http.Cookie, want int) *http.Cookie {
		w := httptest.NewRecorder()
		a.dashboardPrivySession(w, req(http.MethodPost, cookie), "did:privy:"+did)
		if w.Code != want {
			t.Fatalf("sign-in %s: %d %s", did, w.Code, w.Body.String())
		}
		if want == 200 {
			cookies := w.Result().Cookies()
			if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure {
				t.Fatal("missing secure dashboard cookie")
			}
			return cookies[0]
		}
		return nil
	}
	identity := func(cookie *http.Cookie) string {
		t.Helper()
		uid, err := a.identity(req(http.MethodGet, cookie))
		if err != nil {
			t.Fatal(err)
		}
		return uid
	}
	first := signIn("new", nil, 200)
	newID := identity(first)
	retry := signIn("new", first, 200)
	if newID == "" || identity(retry) != newID || identity(first) != "" {
		t.Fatal("signup/reload did not preserve account and rotate session")
	}
	other := signIn("other", nil, 200)
	if uid := identity(other); uid == "" || uid == newID {
		t.Fatal("second identity did not receive isolated account")
	}
	signIn("other", retry, 409)
	signIn("legacy", nil, 409)
	w := httptest.NewRecorder()
	a.dashboardPrivyLink(w, req(http.MethodPost, nil), "did:privy:legacy")
	if w.Code != 401 {
		t.Fatal("link accepted without a legacy session")
	}
	w = httptest.NewRecorder()
	if err := a.createSession(w, req(http.MethodPost, nil), "legacy-fixture"); err != nil {
		t.Fatal(err)
	}
	legacy := w.Result().Cookies()[0]
	for _, check := range []struct {
		did  string
		code int
	}{{"legacy", 204}, {"legacy", 204}, {"other", 409}} {
		w = httptest.NewRecorder()
		a.dashboardPrivyLink(w, req(http.MethodPost, legacy), "did:privy:"+check.did)
		if w.Code != check.code {
			t.Fatalf("link %s: %d", check.did, w.Code)
		}
	}
	linked := signIn("legacy", nil, 200)
	if identity(linked) != "legacy-fixture" {
		t.Fatal("legacy data is not addressed through the original UID")
	}
	w = httptest.NewRecorder()
	a.session(w, req(http.MethodGet, linked))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"balance":5`) {
		t.Fatalf("legacy balance did not survive linking: %s", w.Body)
	}
	w = httptest.NewRecorder()
	a.logout(w, req(http.MethodPost, linked))
	if w.Code != 204 || identity(linked) != "" {
		t.Fatal("logout did not invalidate the cookie")
	}
}

func TestDashboardPrivyAccountEmail(t *testing.T) {
	const did = "did:privy:fixture"
	for _, tt := range []struct {
		name, accounts, email string
		wantWallet, invalid  bool
	}{
		{name: "email OTP", accounts: `[{"type":"email","address":"user@example.invalid","verified_at":42}]`, email: "user@example.invalid"},
		{name: "Google", accounts: `[{"type":"google_oauth","email":"User@Example.Invalid","first_verified_at":42}]`, email: "user@example.invalid"},
		{name: "external wallet only", accounts: `[{"type":"wallet","chain_type":"ethereum","address":"0x0000000000000000000000000000000000000123","wallet_client_type":"metamask","latest_verified_at":42}]`, wantWallet: true},
		{name: "embedded wallet", accounts: `[{"type":"wallet","chain_type":"ethereum","address":"0x0000000000000000000000000000000000000123","connector_type":"embedded","verified_at":42}]`, invalid: true},
		{name: "unverified Google", accounts: `[{"type":"google_oauth","email":"user@example.invalid"}]`, invalid: true},
		{name: "reserved wallet identifier", accounts: `[{"type":"email","address":"test@wallet.dockbench.invalid","verified_at":42}]`, invalid: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			auth := &dashboardPrivyAuth{gate: &stellarPrivyGate{appID: "fixture"}, appSecret: "fixture"}
			auth.client = &http.Client{Transport: privyFixtureTransport(func(_ *http.Request) (*http.Response, error) {
				payload := fmt.Sprintf(`{"id":%q,"linked_accounts":%s}`, did, tt.accounts)
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(payload))}, nil
			})}
			email, err := auth.accountEmail(t.Context(), did)
			if tt.invalid {
				if err == nil {
					t.Fatal("accepted an unsupported or unverified login identity")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if tt.wantWallet {
				again, err := auth.accountEmail(t.Context(), did)
				if err != nil || again != email || !strings.HasSuffix(email, "@wallet.dockbench.invalid") {
					t.Fatal("wallet account did not get a stable, reserved identifier")
				}
			} else if email != tt.email {
				t.Fatalf("account email = %q, want %q", email, tt.email)
			}
		})
	}
}
