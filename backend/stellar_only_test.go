package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestStellarOnlyRejectsCreditCompletions(t *testing.T) {
	app := &app{stellarOnly: true}
	for _, payment := range []string{"", "sandbox-credit"} {
		request := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		request.Header.Set("Dockbench-Payment", payment)
		response := httptest.NewRecorder()
		app.completionRoute("api", func(http.ResponseWriter, *http.Request) {
			t.Fatal("legacy inference was invoked in Stellar-only mode")
		})(response, request)
		if response.Code != http.StatusPaymentRequired {
			t.Fatalf("payment %q returned %d, want 402", payment, response.Code)
		}
	}
}
