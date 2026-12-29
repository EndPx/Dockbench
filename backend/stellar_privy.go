package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
)

type stellarPrivyGate struct {
	appID, clientID, did, uid string
	key                       *ecdsa.PublicKey
	keys                      jose.JSONWebKeySet
}

func configureStellarPrivy(a *app) (*stellarPrivyGate, error) {
	keyPath := os.Getenv("DOCKBENCH_STELLAR_PRIVY_VERIFICATION_KEY_FILE")
	payerFile := os.Getenv("DOCKBENCH_STELLAR_PRIVY_PAYER_FILE")
	if keyPath == "" && payerFile == "" {
		return nil, nil
	}
	g := &stellarPrivyGate{
		appID: os.Getenv("DOCKBENCH_STELLAR_PRIVY_APP_ID"), clientID: os.Getenv("DOCKBENCH_STELLAR_PRIVY_CLIENT_ID"),
		did: os.Getenv("DOCKBENCH_STELLAR_PRIVY_QA_DID"), uid: os.Getenv("DOCKBENCH_STELLAR_PRIVY_QA_UID"),
	}
	if !a.stellarTestnet || a.stellarRunner == nil || a.stellarRunner.asset != "MOCKUSDC" ||
		a.stellarRunner.chatKey != "" || a.origin == "" || !filepath.IsAbs(keyPath) ||
		(a.stellarOwners == nil && !filepath.IsAbs(payerFile)) ||
		g.appID == "" || g.clientID == "" || (a.stellarOwners == nil && (!strings.HasPrefix(g.did, "did:privy:") || g.uid == "")) {
		return nil, errors.New("Privy pilot requires the isolated MOCKUSDC runtime, HTTPS origin and pinned QA settings")
	}
	if os.Getenv("DOCKBENCH_STELLAR_OWNER_CONSENT") == "1" {
		if os.Getenv("DOCKBENCH_STELLAR_OWNER_DRAIN") != "1" &&
			(stellarOwnerKey(os.Getenv("DOCKBENCH_STELLAR_PAYOUT_ADDRESS")) == nil ||
				!filepath.IsAbs(os.Getenv("DOCKBENCH_STELLAR_PAYOUT_KEY_FILE"))) {
			return nil, errors.New("owner consent requires a pinned Stellar payout and absolute credential file")
		}
		if a.stellarOwners != nil {
			if payerFile != "" || !filepath.IsAbs(os.Getenv("DOCKBENCH_STELLAR_OWNER_APP_SECRET_FILE")) {
				return nil, errors.New("multi-owner mode requires a dedicated Privy app credential and no static payer")
			}
			return loadPrivyVerificationKey(g, keyPath)
		}
		var ownerConfig struct {
			AuthorizationKey string `json:"authorizationKey"`
		}
		data, err := os.ReadFile(payerFile)
		if err != nil || json.Unmarshal(data, &ownerConfig) != nil || ownerConfig.AuthorizationKey != "" {
			return nil, errors.New("owner consent payer configuration must not contain a delegated signing key")
		}
	}
	return loadPrivyVerificationKey(g, keyPath)
}

func loadPrivyVerificationKey(g *stellarPrivyGate, keyPath string) (*stellarPrivyGate, error) {
	data, err := os.ReadFile(keyPath)
	if err != nil {
		return nil, errors.New("could not read Privy verification key")
	}
	block, _ := pem.Decode(data)
	if block == nil {
		if json.Unmarshal(data, &g.keys) != nil || len(g.keys.Keys) == 0 {
			return nil, errors.New("Privy verification file must be a PEM public key or a JWKS")
		}
		for _, entry := range g.keys.Keys {
			key, ok := entry.Key.(*ecdsa.PublicKey)
			if !ok || key.Curve != elliptic.P256() || entry.KeyID == "" || (entry.Algorithm != "" && entry.Algorithm != "ES256") {
				return nil, errors.New("Privy JWKS must contain named P-256 public signing keys")
			}
		}
		return g, nil
	}
	if block.Type != "PUBLIC KEY" {
		return nil, errors.New("Privy verification key must be a PEM public key")
	}
	key, err := x509.ParsePKIXPublicKey(block.Bytes)
	g.key, _ = key.(*ecdsa.PublicKey)
	if err != nil || g.key == nil || g.key.Curve != elliptic.P256() {
		return nil, errors.New("Privy ES256 verification requires a P-256 public key")
	}
	return g, nil
}

func (g *stellarPrivyGate) authorize(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return g.authenticate(func(w http.ResponseWriter, r *http.Request, did string) {
		if did != g.did {
			problem(w, http.StatusForbidden, "This Privy account is outside the QA pilot.")
			return
		}
		next(w, r, g.uid)
	})
}

func (g *stellarPrivyGate) authenticate(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || len(raw) > 8192 {
			problem(w, http.StatusUnauthorized, "Privy sign-in required.")
			return
		}
		token, err := jwt.ParseSigned(raw, []jose.SignatureAlgorithm{jose.ES256})
		var claims jwt.Claims
		var privy struct {
			ClientID string `json:"app_client_id"`
			Session  string `json:"sid"`
		}
		if err != nil || len(token.Headers) != 1 {
			problem(w, http.StatusUnauthorized, "Invalid Privy session.")
			return
		}
		key := g.key
		if key == nil {
			matches := g.keys.Key(token.Headers[0].KeyID)
			if len(matches) == 1 {
				key, _ = matches[0].Key.(*ecdsa.PublicKey)
			}
		}
		if key == nil || token.Claims(key, &claims, &privy) != nil ||
			claims.Expiry == nil || claims.IssuedAt == nil || privy.Session == "" ||
			claims.ValidateWithLeeway(jwt.Expected{Issuer: "privy.io", AnyAudience: jwt.Audience{g.appID}, Time: time.Now()}, 0) != nil {
			problem(w, http.StatusUnauthorized, "Invalid Privy session.")
			return
		}
		if !strings.HasPrefix(claims.Subject, "did:privy:") || len(claims.Subject) <= len("did:privy:") || privy.ClientID != g.clientID {
			problem(w, http.StatusForbidden, "This Privy session is outside the configured application client.")
			return
		}
		next(w, r, claims.Subject)
	}
}
