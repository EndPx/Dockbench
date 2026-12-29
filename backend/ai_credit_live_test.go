package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Opt-in provider smoke uses only a freshly created, disposable QA credit database.
func TestLiveSandboxCreditCompletion(t *testing.T) {
	if os.Getenv("DOCKBENCH_LIVE_CREDIT_QA") != "1" {
		t.Skip("requires explicit isolated live credit QA")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal("invalid fixture database configuration")
	}
	defer db.Close()
	var name, server string
	if err = db.QueryRow(ctx, "SELECT current_database(),coalesce(inet_server_addr()::text,'unix')").Scan(&name, &server); err != nil ||
		name != "dockbench_item113_fixture" || server != "unix" {
		t.Fatal("live credit QA requires the disposable socket database")
	}
	if err = migrate(ctx, db); err != nil {
		t.Fatal("fixture migration failed")
	}
	gatewayKey := os.Getenv("DOCKBENCH_WORKERS_AI_TOKEN")
	if len(gatewayKey) < 32 {
		t.Fatal("approved provider gateway credential unavailable")
	}
	owner, key, idempotency := id(), id(), id()
	var raw [32]byte
	if _, err = rand.Read(raw[:]); err != nil {
		t.Fatal("could not generate QA key")
	}
	bearer := apiKeyPrefix + base64.RawURLEncoding.EncodeToString(raw[:])
	digest := sha256.Sum256([]byte(bearer))
	if _, err = db.Exec(ctx, `INSERT INTO users(id,email,password_hash,balance) VALUES ($1,'isolated-credit-qa@example.invalid',''::bytea,1)`, owner); err != nil {
		t.Fatal("could not seed QA sandbox balance")
	}
	if _, err = db.Exec(ctx, `INSERT INTO ai_api_keys(id,user_id,name,digest,suffix) VALUES ($1,$2,'isolated QA',$3,$4)`, key, owner, digest[:], bearer[len(bearer)-6:]); err != nil {
		t.Fatal("could not seed QA bearer")
	}
	a := &app{db: db, origin: "https://dockbench.endpx.workers.dev", tokenBilling: true, workersAIKey: gatewayKey}
	call := func() string {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, a.origin+"/v1/chat/completions", strings.NewReader(`{"model":"workers-granite","messages":[{"role":"user","content":"Respond with one short sentence about software testing."}]}`)).WithContext(ctx)
		r.Header.Set("Authorization", "Bearer "+bearer)
		r.Header.Set("Idempotency-Key", idempotency)
		w := httptest.NewRecorder()
		a.routes().ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("approved live provider completion returned HTTP %d", w.Code)
		}
		var result struct {
			ID      string
			Usage   tokenUsage
			Choices []struct{ Message chatMessage }
		}
		if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.ID == "" || !result.Usage.valid() ||
			len(result.Choices) != 1 || strings.TrimSpace(result.Choices[0].Message.Content) == "" {
			t.Fatal("invalid live completion")
		}
		return w.Body.String()
	}
	first := call()
	if replay := call(); first != replay {
		t.Fatal("replay changed the response")
	}
	var input, output, inRate, outRate, count, cost int64
	if err = db.QueryRow(ctx, `SELECT q.input_tokens,q.output_tokens,q.input_rate,q.output_rate,count(l.id),-sum(l.delta_subcredits)
		FROM ai_requests q JOIN ledger l ON l.user_id=q.user_id AND l.reference_id=q.id AND l.kind='ai_charge'
		WHERE q.user_id=$1 AND q.request_key=$2 AND q.status='completed'
		GROUP BY q.id`, owner, idempotency).Scan(&input, &output, &inRate, &outRate, &count, &cost); err != nil ||
		count != 1 || cost != input*inRate+output*outRate || inRate != 17 || outRate != 112 {
		t.Fatal("live provider receipt and sandbox debit disagree")
	}
	t.Logf("live Workers AI completion: model workers-granite, %d input, %d output, rates %d/%d, %d sandbox subcredits, exactly %d debit; replay matched", input, output, inRate, outRate, cost, count)
}
