package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"
)

func (p *dashboardPrivyAuth) ensureStellarWallet(ctx context.Context, did string) error {
	profile, err := p.profile(ctx, did)
	if err != nil {
		return err
	}
	for _, account := range profile.Accounts {
		if account.Type == "wallet" && account.ChainType == "stellar" {
			return nil
		}
	}

	// Privy enforces external ID uniqueness beyond the idempotency window.
	digest := sha256.Sum256([]byte("dockbench:stellar-onboarding:" + did))
	key := hex.EncodeToString(digest[:])
	body, err := json.Marshal(map[string]any{
		"chain_type":  "stellar",
		"external_id": key,
		"owner":       map[string]string{"user_id": did},
		"entity":      map[string]string{"type": "user", "id": did},
	})
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.privy.io/v1/wallets", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.SetBasicAuth(p.gate.appID, p.appSecret)
	request.Header.Set("privy-app-id", p.gate.appID)
	request.Header.Set("privy-idempotency-key", key)
	request.Header.Set("Content-Type", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusCreated {
		return fmt.Errorf("Privy wallet creation returned HTTP %d", response.StatusCode)
	}
	var wallet struct {
		ChainType         string            `json:"chain_type"`
		Address           string            `json:"address"`
		OwnerID           string            `json:"owner_id"`
		AdditionalSigners []json.RawMessage `json:"additional_signers"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&wallet); err != nil ||
		wallet.ChainType != "stellar" || stellarOwnerKey(wallet.Address) == nil ||
		wallet.OwnerID == "" || len(wallet.AdditionalSigners) != 0 {
		return errors.New("Privy returned an unexpected onboarding wallet")
	}
	wait := time.NewTicker(350 * time.Millisecond)
	defer wait.Stop()
	for {
		select {
		case <-ctx.Done():
			return errors.New("Privy has not confirmed the wallet link")
		case <-wait.C:
		}
		profile, err := p.profile(ctx, did)
		if err != nil {
			continue
		}
		for _, account := range profile.Accounts {
			if account.Type == "wallet" && account.ChainType == "stellar" && account.Address == wallet.Address {
				return nil
			}
		}
	}
}

func (a *app) completeDashboardPrivyLogin(w http.ResponseWriter, r *http.Request, did string, account user) {
	ctx, cancel := context.WithTimeout(r.Context(), 9*time.Second)
	defer cancel()
	if err := a.dashboardPrivy.ensureStellarWallet(ctx, did); err != nil {
		// Leave sign-in available if Privy wallet provisioning is temporarily unavailable.
		log.Printf("Dashboard Stellar wallet provisioning: %v", err)
	}
	a.signIn(w, r, account.ID, account, http.StatusOK)
}
