package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestStellarOwnerApprovalScope(t *testing.T) {
	const address = "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57"
	now := time.Unix(2000, 0)
	digest := strings.Repeat("12", 32)
	raw, _ := hex.DecodeString(digest)
	key := ed25519.NewKeyFromSeed(bytes.Repeat([]byte{7}, 32))
	signature := "0x" + hex.EncodeToString(ed25519.Sign(key, raw))
	consent := stellarOwnerApproval{Address: address, Digest: digest, Expires: now.Unix() + 10, Network: "stellar:testnet", Asset: "MOCKUSDC", Budget: stellarDemoDeposit}
	if !consent.accepts(digest, signature, now) {
		t.Fatal("valid owner approval rejected")
	}
	if consent.accepts(digest, signature, now.Add(10*time.Second)) {
		t.Fatal("expired approval accepted")
	}
	if consent.accepts(strings.Repeat("1", 64), signature, now) {
		t.Fatal("wrong digest accepted")
	}
	if consent.accepts(digest, strings.Repeat("00", 64), now) {
		t.Fatal("wrong signer accepted")
	}
	consent.Address = address[:len(address)-1] + "A"
	if consent.accepts(digest, signature, now) {
		t.Fatal("bad Stellar checksum accepted")
	}
	consent.Address = address
	consent.Network = "stellar:pubnet"
	if consent.accepts(digest, signature, now) {
		t.Fatal("Mainnet approval accepted")
	}
	consent.Network = "stellar:testnet"
	consent.Budget++
	if consent.accepts(digest, signature, now) {
		t.Fatal("larger budget accepted")
	}
}

func TestExplicitStellarRouteFailsClosed(t *testing.T) {
	a := &app{}
	h := a.completionRoute("api", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	for _, tt := range []struct {
		route string
		want  int
	}{
		{"", 204}, {"sandbox-credit", 204}, {stellarPaymentRoute, 503}, {"stellar-mainnet", 400},
	} {
		r := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		if tt.route != "" {
			r.Header.Set("Dockbench-Payment", tt.route)
		}
		w := httptest.NewRecorder()
		h(w, r)
		if w.Code != tt.want {
			t.Fatalf("route %q: got %d want %d", tt.route, w.Code, tt.want)
		}
	}
}
