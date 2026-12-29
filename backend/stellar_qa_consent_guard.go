package main

import (
	"crypto/subtle"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

func qaConsentSessionHandler(uid, edgeKey string, identity func(*http.Request) (string, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet || r.URL.Path != "/session" || r.URL.RawQuery != "" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Dockbench-QA-Edge-Key")), []byte(edgeKey)) != 1 {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		owner, err := identity(r)
		switch {
		case err != nil:
			w.WriteHeader(http.StatusServiceUnavailable)
		case owner == "":
			w.WriteHeader(http.StatusUnauthorized)
		case owner != uid:
			w.WriteHeader(http.StatusForbidden)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

func runQAConsentSessionGuard() error {
	uid := os.Getenv("QA_UID")
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT_QA") != "1" || !stellarHashPattern.MatchString(uid+strings.Repeat("0", 16)) {
		return errors.New("consent session guard requires the verified QA UID")
	}
	data, err := os.ReadFile(os.Getenv("QA_EDGE_KEY_FILE"))
	key := strings.TrimSpace(string(data))
	if err != nil || !stellarHashPattern.MatchString(key) {
		return errors.New("consent session guard requires the private runtime key")
	}
	opts, err := redis.ParseURL(os.Getenv("REDIS_URL"))
	if err != nil {
		return errors.New("consent session guard requires the dashboard session store")
	}
	// This handler exclusively uses app.identity, a GET on an existing session.
	opts.DialTimeout = 3 * time.Second
	opts.ReadTimeout = 3 * time.Second
	cache := redis.NewClient(opts)
	defer cache.Close()
	a := &app{redis: cache}
	addr := "127.0.0.1:8122"
	if os.Getenv("QA_SECOND_SESSION_GUARD") == "1" {
		addr = "127.0.0.1:8124"
	}
	server := &http.Server{Addr: addr, Handler: qaConsentSessionHandler(uid, key, a.identity),
		ReadHeaderTimeout: 4 * time.Second, WriteTimeout: 6 * time.Second, MaxHeaderBytes: 16 << 10}
	return server.ListenAndServe()
}
