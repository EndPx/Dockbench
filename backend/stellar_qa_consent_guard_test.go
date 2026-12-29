package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestQAConsentSessionGuard(t *testing.T) {
	const uid = "verified-qa-id"
	const key = "fixture"
	for _, tt := range []struct {
		name, owner, key string
		status           int
	}{
		{"anonymous", "", key, 401}, {"other", "different-owner", key, 403}, {"wrong edge key", uid, "other", 403}, {"verified", uid, key, 204},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/session", nil)
			r.Header.Set("Dockbench-QA-Edge-Key", tt.key)
			w := httptest.NewRecorder()
			qaConsentSessionHandler(uid, key, func(*http.Request) (string, error) { return tt.owner, nil }).ServeHTTP(w, r)
			if w.Code != tt.status || w.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("unexpected status %d", w.Code)
			}
		})
	}
}
