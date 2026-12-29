package main

import (
	"crypto/ed25519"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const ownerConsentAddress = "127.0.0.1:8121"

// An immutable operation prepared by the pinned Stellar runner.
type stellarOwnerApproval struct {
	SessionID  string `json:"sessionId,omitempty"`
	Recipient  string `json:"recipient,omitempty"`
	Address    string `json:"address"`
	Operation  string `json:"operation"`
	Digest     string `json:"digest"`
	Expires    int64  `json:"expires"`
	FeeStroops string `json:"feeStroops"`
	Envelope   string `json:"unsignedEnvelope"`
	Network    string `json:"network"`
	Asset      string `json:"asset"`
	Budget     int64  `json:"budgetBaseUnits"`
}

func stellarOwnerKey(address string) ed25519.PublicKey {
	raw, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(address)
	if err != nil || len(raw) != 35 || raw[0] != 48 {
		return nil
	}
	var crc uint16
	for _, b := range raw[:33] {
		crc ^= uint16(b) << 8
		for range 8 {
			if crc&0x8000 != 0 {
				crc = (crc << 1) ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	if raw[33] != byte(crc) || raw[34] != byte(crc>>8) {
		return nil
	}
	return ed25519.PublicKey(raw[1:33])
}

func (p stellarOwnerApproval) accepts(digest, signature string, now time.Time) bool {
	if p.Digest != digest || !stellarHashPattern.MatchString(digest) || now.Unix() >= p.Expires ||
		p.Network != "stellar:testnet" || p.Asset != "MOCKUSDC" || !validStellarBudget(p.Budget) {
		return false
	}
	key := stellarOwnerKey(p.Address)
	data, _ := hex.DecodeString(digest)
	bytes, err := hex.DecodeString(strings.TrimPrefix(signature, "0x"))
	return err == nil && key != nil && ed25519.Verify(key, data, bytes)
}

func readStellarApproval(path string) (stellarOwnerApproval, error) {
	var approval stellarOwnerApproval
	file, err := os.Open(path)
	if err != nil {
		return approval, err
	}
	defer file.Close()
	err = json.NewDecoder(io.LimitReader(file, 512<<10)).Decode(&approval)
	return approval, err
}

func (a *app) stellarOwnerConsent(w http.ResponseWriter, r *http.Request, uid string) {
	if r.URL.RawQuery != "" {
		problem(w, 409, "Owner consent is unavailable.")
		return
	}
	var session, stage string
	var payload []byte
	err := a.db.QueryRow(r.Context(), "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&session, &stage, &payload)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "No pending owner consent.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if !requestKeyPattern.MatchString(session) {
		problem(w, 409, "Invalid session.")
		return
	}
	dir := filepath.Join(a.stellarRunner.root, session)
	pendingPath := filepath.Join(dir, "owner-consent.json")
	pending, err := readStellarApproval(pendingPath)
	if errors.Is(err, os.ErrNotExist) {
		problem(w, 404, "No pending owner consent.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	recovery := a.stellarOwners != nil && stage == "open" && (pending.Operation == "closeStartHash" || pending.Operation == "refundHash")
	if !recovery && (stage != "ready" || os.Getenv("DOCKBENCH_STELLAR_OWNER_DRAIN") == "1" ||
		(pending.Operation != "uploadHash" && pending.Operation != "fundingHash")) {
		problem(w, 409, "Owner consent is unavailable at this stage.")
		return
	}
	if time.Now().Unix() >= pending.Expires {
		problem(w, 410, "Owner approval expired.")
		return
	}
	if a.stellarOwners != nil {
		var scope stellarEvidence
		if json.Unmarshal(payload, &scope) != nil || (scope.BudgetBaseUnits != 0 &&
			(scope.BudgetBaseUnits != pending.Budget || scope.Payer != pending.Address || scope.Recipient != pending.Recipient)) {
			problem(w, 409, "Pending approval is outside the reserved wallet, budget or payout.")
			return
		}
		pending.SessionID = session
		if stellarOwnerKey(pending.Recipient) == nil {
			problem(w, 409, "Pending payout is unavailable.")
			return
		}
	}
	if r.Method == http.MethodGet {
		respond(w, 200, pending)
		return
	}
	var body struct{ Digest, Signature, SessionID string }
	fields := []string{"digest", "signature", "sessionId?"}
	if a.stellarOwners != nil {
		fields[2] = "sessionId"
	}
	if !readJSON(w, r, &body, fields...) {
		return
	}
	if (a.stellarOwners != nil && body.SessionID != session) || !pending.accepts(body.Digest, body.Signature, time.Now()) {
		problem(w, 403, "Signature does not match the pending wallet approval.")
		return
	}
	if a.stellarOwners != nil && pending.Operation == "fundingHash" {
		quote, err := a.stellarOwnerQuote(r.Context())
		if err != nil {
			problem(w, 502, "Testnet wallet funding readiness could not be verified.")
			return
		}
		if quote.Payer != pending.Address || quote.Available < pending.Budget || time.Now().Unix() >= pending.Expires {
			respond(w, 409, map[string]any{"error": "Wallet funds or approval changed. Recheck the session before retrying.", "quote": quote})
			return
		}
	}
	file, err := os.CreateTemp(dir, ".owner-approval-")
	if err != nil {
		internal(w, err)
		return
	}
	defer os.Remove(file.Name())
	err = json.NewEncoder(file).Encode(map[string]string{"digest": body.Digest, "signature": "0x" + strings.TrimPrefix(body.Signature, "0x")})
	err = errors.Join(err, file.Close())
	if err != nil {
		internal(w, err)
		return
	}
	// Only the first valid submission wins. The runner independently verifies the signature.
	if err = os.Link(file.Name(), filepath.Join(dir, "owner-consent-signature")); errors.Is(err, os.ErrExist) {
		problem(w, 409, "Approval has already been submitted.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}
