package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
)

const circleUSDCStellarTestnetIssuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"

var stellarBalanceText = regexp.MustCompile(`^[0-9]+\.[0-9]{7}$`)

type dashboardWalletSnapshot struct {
	Network   string `json:"network"`
	Asset     string `json:"asset"`
	Address   string `json:"address,omitempty"`
	Balance   string `json:"balance,omitempty"`
	Activated bool   `json:"activated"`
}

func (a *app) dashboardStellarWallet(w http.ResponseWriter, r *http.Request, uid string) {
	ctx, cancel := context.WithTimeout(r.Context(), 14*time.Second)
	defer cancel()
	var did string
	err := a.db.QueryRow(ctx, "SELECT did FROM dashboard_privy_identities WHERE user_id=$1", uid).Scan(&did)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 403, "Sign in through Privy to view your Stellar wallet.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	p := a.dashboardPrivy
	profile, err := p.profile(ctx, did)
	if err != nil {
		problem(w, 502, "The linked Privy wallet is temporarily unavailable.")
		return
	}
	result := dashboardWalletSnapshot{Network: "stellar:testnet", Asset: "USDC"}
	for _, account := range profile.Accounts {
		if account.Type != "wallet" || account.ChainType != "stellar" || account.ConnectorType != "embedded" ||
			(account.WalletClientType != "privy" && account.WalletClient != "privy") || stellarOwnerKey(account.Address) == nil {
			continue
		}
		if result.Address != "" && result.Address != account.Address {
			problem(w, 409, "More than one Stellar wallet is linked.")
			return
		}
		result.Address = account.Address
	}
	if result.Address == "" {
		respond(w, 200, result)
		return
	}
	balance, activated, err := readCircleUSDCTestnet(ctx, p.client, result.Address)
	if err != nil {
		problem(w, 502, "Stellar Testnet balance is temporarily unavailable.")
		return
	}
	result.Balance = balance
	result.Activated = activated
	respond(w, 200, result)
}

func readCircleUSDCTestnet(ctx context.Context, client *http.Client, address string) (string, bool, error) {
	if stellarOwnerKey(address) == nil {
		return "", false, errors.New("invalid Stellar address")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://horizon-testnet.stellar.org/accounts/"+address, nil)
	if err != nil {
		return "", false, err
	}
	response, err := client.Do(request)
	if err != nil {
		return "", false, err
	}
	defer response.Body.Close()
	const zero = "0.0000000"
	if response.StatusCode == http.StatusNotFound {
		return zero, false, nil
	}
	if response.StatusCode != http.StatusOK {
		return "", false, errors.New("Horizon account unavailable")
	}
	var result struct {
		AccountID string `json:"account_id"`
		Balances  []struct {
			Asset   string `json:"asset_code"`
			Issuer  string `json:"asset_issuer"`
			Balance string `json:"balance"`
		} `json:"balances"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil || result.AccountID != address {
		return "", false, errors.New("Horizon account could not be verified")
	}
	for _, asset := range result.Balances {
		if asset.Asset == "USDC" && asset.Issuer == circleUSDCStellarTestnetIssuer {
			if !stellarBalanceText.MatchString(asset.Balance) {
				return "", false, errors.New("invalid Circle USDC balance")
			}
			return asset.Balance, true, nil
		}
	}
	return zero, true, nil
}
