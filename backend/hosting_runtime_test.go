package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestHostingBillableSeconds(t *testing.T) {
	t0 := time.Date(2026, 12, 29, 6, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		ready, end time.Time
		want       int64
	}{
		{time.Time{}, t0, 0},
		{t0, time.Time{}, 0},
		{t0, t0.Add(-time.Second), 0},
		{t0, t0.Add(43*time.Second + 950*time.Millisecond), 43},
		{t0, t0.Add(46*time.Second), 45},
	} {
		if got := hostingBillableSeconds(tc.ready, tc.end); got != tc.want {
			t.Errorf("billable seconds = %d, want %d", got, tc.want)
		}
	}
}

func TestHostingJournalRequiresAnImmutableServerMeter(t *testing.T) {
	t.Setenv("DOCKBENCH_STELLAR_HOSTING_METER", "1")
	root := t.TempDir()
	secret := strings.Repeat("x", 32)
	service, err := stellarDemoJournal(aiProvider{}, secret, filepath.Join(root, "dockbench-ledger.json"), false)
	if err != nil {
		t.Fatal(err)
	}
	req := func(action, extra string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "/stellar-demo", bytes.NewBufferString(
			`{"action":"`+action+`","channel":"C`+strings.Repeat("A", 55)+`"`+extra+"}"))
		r.Header.Set("Authorization", "Bearer "+secret)
		result := httptest.NewRecorder()
		service.ServeHTTP(result, r)
		return result
	}
	if got := req("quote", "").Code; got != http.StatusConflict {
		t.Fatalf("missing meter returned %d", got)
	}
	meter := filepath.Join(root, "hosting-meter.json")
	if err := saveHostingSeconds(meter, 12); err != nil {
		t.Fatal(err)
	}
	if err := saveHostingSeconds(meter, 13); err == nil {
		t.Fatal("a different usage value overwrote the recorded meter")
	}
	result := req("quote", "")
	var ledger stellarDemoLedger
	if result.Code != http.StatusOK || json.Unmarshal(result.Body.Bytes(), &ledger) != nil ||
		!ledger.priced() || ledger.Seconds != 12 || ledger.Amount != 12000 || ledger.Usage != (tokenUsage{}) {
		t.Fatalf("invalid hosting quote: %d %s", result.Code, result.Body)
	}
	result = req("paid", `,"receipt":"receipt-one"`)
	if result.Code != http.StatusOK {
		t.Fatalf("could not record receipt: %d", result.Code)
	}
	if got := req("paid", `,"receipt":"receipt-two"`).Code; got != http.StatusConflict {
		t.Fatalf("different receipt returned %d", got)
	}
}

func TestHostingRecordedUsageSurvivesRestoredRuntimeLimit(t *testing.T) {
	for _, tc := range []struct {
		seconds int64
		valid   bool
	}{
		{45, true},
		{303, true},
		{315, true},
		{316, false},
	} {
		ledger := stellarDemoLedger{Model: hostingProduct, Seconds: tc.seconds, Amount: tc.seconds * hostingSecondRate}
		if ledger.priced() != tc.valid {
			t.Errorf("recorded usage for %d seconds: want valid=%t", tc.seconds, tc.valid)
		}
	}
}
