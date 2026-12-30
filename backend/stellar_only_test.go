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

func TestStellarQwenResolution(t *testing.T) {
	const granite = "@cf/ibm-granite/granite-4.0-h-micro"
	app := &app{stellarOnly: true, stellarCatalogModel: granite, workersAIKey: "fixture"}
	t.Setenv("DOCKBENCH_STELLAR_QWEN", "")
	if _, found := app.resolveStellarCatalogModel("qwen-coder"); found {
		t.Fatal("the disabled model was advertised")
	}
	t.Setenv("DOCKBENCH_STELLAR_QWEN", "1")
	for _, name := range []string{"qwen-coder", "workers-qwen-coder", stellarQwenProviderModel} {
		model, found := app.resolveStellarCatalogModel(name)
		if !found || model.Model != stellarQwenProviderModel || model.ID != "workers-qwen-coder" {
			t.Fatalf("%q did not resolve to the paid Qwen model", name)
		}
		if model.Pricing.InputMilliUSDPerMillion != stellarDemoInputRate*100 ||
			model.Pricing.OutputMilliUSDPerMillion != stellarDemoOutputRate*100 {
			t.Fatal("Qwen's catalogue rates differ from the Stellar meter")
		}
	}
	if _, found := app.resolveStellarCatalogModel("mistral"); found {
		t.Fatal("an unconfigured model entered the paid catalogue")
	}
}
