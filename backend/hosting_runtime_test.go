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
		{t0, t0.Add(46*time.Second), 46},
		{t0, t0.Add(29*time.Minute + 59*time.Second), 1799},
		{t0, t0.Add(31*time.Minute), 1800},
	} {
		if got := hostingBillableSeconds(tc.ready, tc.end); got != tc.want {
			t.Errorf("billable seconds = %d, want %d", got, tc.want)
		}
	}
}

func TestHostingRuntimeAndReserveCoverThirtyMinutes(t *testing.T) {
	ready := time.Date(2026, 12, 29, 6, 0, 0, 0, time.UTC)
	run := hostingRun{State: "running", ReadyAt: ready}
	if !hostingWithinRuntime(run, ready.Add(16*time.Minute)) ||
		!hostingWithinRuntime(run, ready.Add(30*time.Minute-time.Second)) ||
		hostingWithinRuntime(run, ready.Add(30*time.Minute)) {
		t.Fatal("the hosting preview must stay available through the paid runtime")
	}
	amount, valid := hostingCharge(30*60, hostingDailyTariff)
	if !valid || amount != 208333 || amount >= hostingReserveLimit {
		t.Fatalf("the reserve must cover 30 minutes and allow a refund: amount=%d, valid=%t", amount, valid)
	}
	if hostingMinReserve != amount {
		t.Fatalf("minimum reserve = %d, want %d", hostingMinReserve, amount)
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
	if err := saveHostingMeter(meter, hostingMeter{Seconds: 12, Tariff: hostingDailyTariff}); err != nil {
		t.Fatal(err)
	}
	if err := saveHostingMeter(meter, hostingMeter{Seconds: 12}); err == nil {
		t.Fatal("a different usage value overwrote the recorded meter")
	}
	result := req("quote", "")
	var ledger stellarDemoLedger
	if result.Code != http.StatusOK || json.Unmarshal(result.Body.Bytes(), &ledger) != nil ||
		!ledger.priced() || ledger.Seconds != 12 || ledger.Amount != 1388 || ledger.HostingTariff != hostingDailyTariff || ledger.Usage != (tokenUsage{}) {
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

func TestHostingTariffProrationAndLegacyMeter(t *testing.T) {
	for _, tc := range []struct {
		seconds int64
		tariff  string
		want    int64
		valid   bool
	}{
		{4, hostingDailyTariff, 462, true},
		{45, hostingDailyTariff, 5208, true},
		{86400, hostingDailyTariff, 10000000, true},
		{86401, hostingDailyTariff, 0, false},
		{12, "", 12000, true},
		{12, "unknown", 0, false},
	} {
		value, valid := hostingCharge(tc.seconds, tc.tariff)
		if valid != tc.valid || (valid && value != tc.want) {
			t.Errorf("charge for %d seconds at %q = %d, %t; want %d, %t", tc.seconds, tc.tariff, value, valid, tc.want, tc.valid)
		}
	}
	path := filepath.Join(t.TempDir(), "hosting-meter.json")
	if err := saveStellarJSON(path, 12); err != nil {
		t.Fatal(err)
	}
	if err := saveHostingMeter(path, hostingMeter{Seconds: 12}); err != nil {
		t.Fatal(err)
	}
	if err := saveHostingMeter(path, hostingMeter{Seconds: 12, Tariff: hostingDailyTariff}); err == nil {
		t.Fatal("a new tariff overwrote the legacy meter")
	}
}

func TestHostingRegistryAdmission(t *testing.T) {
	worker := &workloadWorker{pinned: hostingImage}
	fixed, err := worker.hostingWorkload(workloadInput{})
	if err != nil || fixed != (workloadInput{Image: hostingImage, Port: 8080}) {
		t.Fatalf("the existing QA mode did not retain its pinned workload")
	}
	pinned := workloadInput{
		Image: "docker.io/traefik/whoami@sha256:200689790a0a0ea48ca45992e0450bc26ccab5307375b41c84dfc4f2475937ab",
		Port: 80,
	}
	if _, err = worker.hostingWorkload(pinned); err == nil {
		t.Fatal("registry mode was disabled")
	}
	worker.hostingRegistry = true
	if admitted, err := worker.hostingWorkload(pinned); err != nil || admitted != pinned {
		t.Fatal("the digest-pinned workload and its port must pass together")
	}
	for _, input := range []workloadInput{
		{Image: "docker.io/traefik/whoami:v1.11.0", Port: 80},
		{Image: "internal.example/traefik/whoami@sha256:200689790a0a0ea48ca45992e0450bc26ccab5307375b41c84dfc4f2475937ab", Port: 80},
		{Image: pinned.Image, Port: 0},
	} {
		if _, err := worker.hostingWorkload(input); err == nil {
			t.Fatalf("unexpectedly admitted %#v", input)
		}
	}
}
