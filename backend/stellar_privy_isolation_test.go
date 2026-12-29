package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

func TestStellarPrivyAccountIsolation(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.ES256, Key: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	gate := stellarPrivyGate{appID: "app", clientID: "root", did: "did:privy:qa", uid: "isolated-qa", key: &key.PublicKey}
	handler := gate.authorize(func(w http.ResponseWriter, r *http.Request, uid string) {
		if uid != gate.uid {
			t.Fatalf("unexpected private UID %s", uid)
		}
		w.WriteHeader(http.StatusNoContent)
	})
	for _, tt := range []struct {
		name, subject, audience, client string
		expires                         time.Duration
		status                          int
	}{
		{"allowed", gate.did, gate.appID, gate.clientID, time.Hour, 204},
		{"anonymous", "", "", "", 0, 401},
		{"other DID", "did:privy:other", gate.appID, gate.clientID, time.Hour, 403},
		{"other app", gate.did, "other", gate.clientID, time.Hour, 401},
		{"other client", gate.did, gate.appID, "other", time.Hour, 403},
		{"expired", gate.did, gate.appID, gate.clientID, -time.Minute, 401},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/api/stellar-qa/session", nil)
			if tt.subject != "" {
				token, err := jwt.Signed(signer).
					Claims(jwt.Claims{Issuer: "privy.io", Subject: tt.subject, Audience: jwt.Audience{tt.audience}, IssuedAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)), Expiry: jwt.NewNumericDate(time.Now().Add(tt.expires))}).
					Claims(map[string]any{"sid": "fixture", "app_client_id": tt.client}).Serialize()
				if err != nil {
					t.Fatal(err)
				}
				r.Header.Set("Authorization", "Bearer "+token)
			}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != tt.status {
				t.Fatalf("status %d, want %d", w.Code, tt.status)
			}
			publicStatus := tt.status
			if tt.name == "other DID" {
				publicStatus = http.StatusNoContent
			}
			w = httptest.NewRecorder()
			gate.authenticate(func(w http.ResponseWriter, _ *http.Request, did string) {
				if did != tt.subject {
					t.Fatalf("unexpected verified DID %s", did)
				}
				w.WriteHeader(http.StatusNoContent)
			}).ServeHTTP(w, r)
			if w.Code != publicStatus {
				t.Fatalf("base authentication status %d, want %d", w.Code, publicStatus)
			}
		})
	}
}
