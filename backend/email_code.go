package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	emailCodeStartPath  = "/api/auth/email/start"
	emailCodeVerifyPath = "/api/auth/email/verify"
)

func (auth *supabaseAuth) postEmailAuth(ctx context.Context, path string, payload any) (*http.Response, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, auth.projectURL+"/auth/v1/"+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	request.Header.Set("apikey", auth.publishableKey)
	request.Header.Set("Content-Type", "application/json")
	return auth.client.Do(request)
}

func (a *app) startEmailCode(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Email          string `json:"email"`
		TurnstileToken string `json:"turnstileToken"`
	}
	if !readJSON(w, r, &input, "email", "turnstileToken?") {
		return
	}
	email, valid := normalizedEmail(input.Email)
	if !valid {
		problem(w, http.StatusBadRequest, "Use a valid email address.")
		return
	}
	if a.turnstile != nil && !a.turnstile.verify(w, r, input.TurnstileToken, "email_otp") {
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	var registered bool
	if err := a.db.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE email=$1)", email).Scan(&registered); err != nil {
		internal(w, err)
		return
	}
	if !registered {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	response, err := a.supabase.postEmailAuth(ctx, "otp", map[string]any{"email": email, "create_user": true})
	if err != nil {
		problem(w, http.StatusBadGateway, "Email delivery is unavailable. Try again or use another sign-in method.")
		return
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK, http.StatusAccepted, http.StatusNoContent:
		w.WriteHeader(http.StatusNoContent)
	case http.StatusTooManyRequests:
		problem(w, http.StatusTooManyRequests, "Wait a minute before requesting another code.")
	default:
		problem(w, http.StatusBadGateway, "Email delivery is unavailable. Try again or use another sign-in method.")
	}
}

func (a *app) verifyEmailCode(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if !readJSON(w, r, &input, "email", "code") {
		return
	}
	email, valid := normalizedEmail(input.Email)
	code := strings.TrimSpace(input.Code)
	if !valid || len(code) < 6 || len(code) > 10 || strings.IndexFunc(code, func(r rune) bool { return r < '0' || r > '9' }) != -1 {
		problem(w, http.StatusBadRequest, "Enter the verification code from your email.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	response, err := a.supabase.postEmailAuth(ctx, "verify", map[string]string{"email": email, "token": code, "type": "email"})
	if err != nil {
		problem(w, http.StatusBadGateway, "Email verification is unavailable. Try again.")
		return
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		problem(w, http.StatusTooManyRequests, "Too many verification attempts. Wait a moment and retry.")
		return
	}
	if response.StatusCode >= 500 {
		problem(w, http.StatusBadGateway, "Email verification is unavailable. Try again.")
		return
	}
	var verified struct {
		User struct {
			ID               string    `json:"id"`
			Email            string    `json:"email"`
			EmailConfirmedAt time.Time `json:"email_confirmed_at"`
		} `json:"user"`
	}
	if response.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&verified) != nil ||
		verified.User.ID == "" || verified.User.EmailConfirmedAt.IsZero() || !strings.EqualFold(verified.User.Email, email) {
		problem(w, http.StatusUnauthorized, "That verification code is invalid or expired.")
		return
	}
	var u user
	err = a.db.QueryRow(ctx, "SELECT id,email,balance,balance_subcredits FROM users WHERE email=$1", email).Scan(&u.ID, &u.Email, &u.Balance, &u.BalanceSubcredits)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, http.StatusNotFound, "Create your Dockbench account before signing in by email.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	a.signIn(w, r, u.ID, u, http.StatusOK)
}
