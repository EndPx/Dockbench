package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type managedHermes struct {
	owner  string
	config string
}

type hermesStatus struct {
	Available bool `json:"available"`
	Running   bool `json:"running"`
	Reachable bool `json:"reachable"`
}

func configureManagedHermes(ctx context.Context, db *pgxpool.Pool) (*managedHermes, error) {
	email := strings.ToLower(strings.TrimSpace(os.Getenv("DOCKBENCH_HERMES_OWNER_EMAIL")))
	config := strings.TrimSpace(os.Getenv("DOCKBENCH_HERMES_SSH_CONFIG"))
	if email == "" && config == "" {
		return nil, nil
	}
	if email == "" || !filepath.IsAbs(config) {
		return nil, errors.New("Hermes pilot requires an owner email and an absolute SSH configuration path")
	}
	if info, err := os.Stat(config); err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("Hermes SSH configuration is unavailable")
	}
	var owner string
	if err := db.QueryRow(ctx, "SELECT id FROM users WHERE email=$1", email).Scan(&owner); err != nil || owner == "" {
		return nil, errors.New("Hermes pilot owner is not registered in Dockbench")
	}
	return &managedHermes{owner: owner, config: config}, nil
}

func (h *managedHermes) allows(uid string) bool {
	return h != nil && uid != "" && h.owner == uid
}

func (h *managedHermes) command(ctx context.Context, action string, input []byte) (hermesStatus, error) {
	switch action {
	case "status", "start", "stop", "router":
	default:
		return hermesStatus{}, errors.New("invalid Hermes action")
	}
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "ssh", "-F", h.config, "-T",
		"-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
		"-o", "ConnectTimeout=6", "-o", "ClearAllForwardings=yes",
		"dockbench-hermes-pilot", action)
	if len(input) != 0 {
		cmd.Stdin = bytes.NewReader(input)
	}
	// The forced command emits a short status. Keep vendor logs off the dashboard.
	raw, err := cmd.Output()
	if err != nil || len(raw) > 256 {
		return hermesStatus{}, errors.New("Hermes worker unavailable")
	}
	var status hermesStatus
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&status); err != nil || !status.Available {
		return hermesStatus{}, errors.New("invalid Hermes worker status")
	}
	status.Reachable = true
	return status, nil
}

func (a *app) managedHermesStatus(w http.ResponseWriter, r *http.Request, uid string) {
	if !a.hermes.allows(uid) {
		respond(w, http.StatusOK, hermesStatus{})
		return
	}
	status, err := a.hermes.command(r.Context(), "status", nil)
	if err != nil {
		status.Available = true
	}
	respond(w, http.StatusOK, status)
}

func (a *app) managedHermesControl(w http.ResponseWriter, r *http.Request, uid string) {
	if !a.hermes.allows(uid) {
		problem(w, http.StatusNotFound, "Hermes pilot is not available for this account.")
		return
	}
	action := r.PathValue("action")
	if action == "router" {
		a.configureHermesRouter(w, r)
		return
	}
	if action != "start" && action != "stop" {
		problem(w, http.StatusNotFound, "Unknown Hermes action.")
		return
	}
	if r.URL.RawQuery != "" || r.ContentLength != 0 {
		problem(w, http.StatusBadRequest, "Hermes lifecycle actions do not accept parameters.")
		return
	}
	a.managedHermesAction(w, r, action)
}

func (a *app) managedHermesAction(w http.ResponseWriter, r *http.Request, action string) {
	status, err := a.hermes.command(r.Context(), action, nil)
	if err != nil {
		problem(w, http.StatusServiceUnavailable, "The Hermes host could not complete the request. Check status before trying again.")
		return
	}
	respond(w, http.StatusOK, status)
}

func (a *app) configureHermesRouter(w http.ResponseWriter, r *http.Request) {
	var credential struct {
		APIKey      string `json:"api_key"`
		AccessToken string `json:"privy_access_token"`
		Model       string `json:"model"`
	}
	if r.URL.RawQuery != "" {
		problem(w, http.StatusBadRequest, "Unexpected Router query parameters.")
		return
	}
	if !readJSON(w, r, &credential, "api_key", "privy_access_token", "model") {
		return
	}
	if !strings.HasPrefix(credential.APIKey, apiKeyPrefix) || len(credential.APIKey) != len(apiKeyPrefix)+43 ||
		strings.ContainsAny(credential.APIKey+credential.AccessToken, " \t\r\n") ||
		len(credential.AccessToken) == 0 || len(credential.AccessToken) > 8192 ||
		(credential.Model != "granite" && credential.Model != "qwen-coder") {
		problem(w, http.StatusBadRequest, "Use a Dockbench API key, a current Privy session, and a supported Testnet model.")
		return
	}
	payload, err := json.Marshal(credential)
	if err != nil {
		problem(w, http.StatusInternalServerError, "The Router credential could not be prepared.")
		return
	}
	if _, err := a.hermes.command(r.Context(), "router", payload); err != nil {
		problem(w, http.StatusServiceUnavailable, "The Hermes host could not configure the Router.")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}
