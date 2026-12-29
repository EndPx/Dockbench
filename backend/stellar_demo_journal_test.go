package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestStellarJournalDispatchAndRestart(t *testing.T) {
	const secret = "fixture-only"
	channel := "C" + strings.Repeat("A", 55)
	for _, tc := range []struct {
		name      string
		ambiguous bool
	}{{"completed replay", false}, {"unknown outcome", true}} {
		t.Run(tc.name, func(t *testing.T) {
			var calls atomic.Int32
			path := filepath.Join(t.TempDir(), "journal.json")
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				calls.Add(1)
				if tc.ambiguous {
					w.WriteHeader(502)
					return
				}
				w.Write([]byte(`{"choices":[{"message":{"content":"fixture response"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":3}}`))
			}))
			defer provider.Close()
			newHandler := func() http.Handler {
				t.Helper()
				h, err := stellarDemoJournal(aiProvider{provider.URL, "fixture", "fixture"}, secret, path, false)
				if err != nil {
					t.Fatal(err)
				}
				return h
			}
			call := func(h http.Handler, action string) *httptest.ResponseRecorder {
				t.Helper()
				req := httptest.NewRequest(http.MethodPost, "/stellar-demo", strings.NewReader(`{"action":"`+action+`","channel":"`+channel+`","receipt":"fixture"}`))
				req.Header.Set("Authorization", "Bearer "+secret)
				res := httptest.NewRecorder()
				h.ServeHTTP(res, req)
				return res
			}
			first := call(newHandler(), "quote")
			h := newHandler()
			second := call(h, "quote")
			if tc.ambiguous {
				if first.Code != 502 || second.Code != 409 || call(h, "paid").Code != 409 {
					t.Fatal("ambiguous quote must not be replayed or paid")
				}
			} else {
				if first.Code != 200 || second.Code != 200 || first.Body.String() != second.Body.String() {
					t.Fatal("the same quote should be returned after restart")
				}
				var quote stellarDemoLedger
				if json.Unmarshal(second.Body.Bytes(), &quote) != nil || quote.Amount != 221 || quote.Dispatching {
					t.Fatalf("unexpected quote: %+v", quote)
				}
				if got := call(h, "paid"); got.Code != 200 {
					t.Fatalf("receipt write returned %d", got.Code)
				}
			}
			if calls.Load() != 1 {
				t.Fatalf("provider received %d calls", calls.Load())
			}
		})
	}
}
