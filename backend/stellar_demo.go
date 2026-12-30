package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

const stellarDemoDeposit = 10_000_000
const stellarDemoInputRate = 11
const stellarDemoOutputRate = 37

func stellarDemoUsagePriced(usage tokenUsage, amount int64) bool {
	return amount > 0 && amount <= stellarDemoDeposit &&
		usage.Input > 0 && usage.Input <= stellarDemoDeposit/stellarDemoInputRate &&
		usage.Output > 0 && usage.Output <= stellarDemoDeposit/stellarDemoOutputRate &&
		amount == usage.Input*stellarDemoInputRate+usage.Output*stellarDemoOutputRate
}

var stellarContractPattern = regexp.MustCompile(`^C[A-Z2-7]{55}$`)
var stellarHashPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)

type stellarDemoLedger struct {
	Channel      string     `json:"channel"`
	ID           string     `json:"id"`
	Model        string     `json:"model"`
	Usage        tokenUsage `json:"usage"`
	Seconds      int64      `json:"seconds,omitempty"`
	HostingTariff string    `json:"hostingTariff,omitempty"`
	Amount       int64      `json:"amount"`
	Reply        string     `json:"reply"`
	Receipt      string     `json:"receipt,omitempty"`
	Close        string     `json:"closeHash,omitempty"`
	Dispatching  bool       `json:"dispatching,omitempty"`
	FinishReason string     `json:"finish_reason,omitempty"`
}

func saveStellarJSON(path string, value any) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".stellar-ledger-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	err = json.NewEncoder(file).Encode(value)
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err := errors.Join(err, closeErr); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), path); err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		return nil
	}
	dir, err := os.Open(filepath.Dir(path))
	if err != nil {
		return err
	}
	return errors.Join(dir.Sync(), dir.Close())
}

// This entry point serves one Testnet channel and one request on loopback.
// It uses a dedicated journal and the same provider usage parser as the AI API.
func runStellarDemo() error {
	var provider aiProvider
	var err error
	if os.Getenv("DOCKBENCH_STELLAR_HOSTING_METER") != "1" {
		provider, err = configuredProvider()
		if err != nil || provider.mode() != "live" { return errors.New("stellar-demo requires a live inference provider") }
	}
	secret, path := os.Getenv("DOCKBENCH_STELLAR_PRIVATE_KEY"), os.Getenv("DOCKBENCH_STELLAR_LEDGER")
	if len(secret) < 32 || !filepath.IsAbs(path) {
		return errors.New("stellar-demo requires a private bridge token and absolute journal path")
	}
	handler, err := stellarDemoJournal(provider, secret, path, os.Getenv("DOCKBENCH_STELLAR_STREAM") == "1")
	if err != nil {
		return err
	}
	address := env("DOCKBENCH_STELLAR_JOURNAL_ADDR", "127.0.0.1:18182")
	if !validLoopbackAddress(address) {
		return errors.New("stellar-demo journal requires a loopback address")
	}
	server := &http.Server{Addr: address, Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	fmt.Println("Dockbench Stellar Testnet journal listening on", server.Addr)
	return server.ListenAndServe()
}

func stellarDemoJournal(provider aiProvider, secret, path string, stream bool) (http.Handler, error) {
	var ledger stellarDemoLedger
	if data, err := os.ReadFile(path); err == nil {
		if err := json.Unmarshal(data, &ledger); err != nil {
			return nil, err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	var mu sync.Mutex
	mux := http.NewServeMux()
	mux.HandleFunc("POST /stellar-demo", func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+secret)) != 1 {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		var input struct {
			Action, Channel, Receipt, CloseHash string
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&input) != nil || !stellarContractPattern.MatchString(input.Channel) {
			http.Error(w, "Invalid request", http.StatusBadRequest)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if ledger.ID != "" && ledger.Channel != input.Channel {
			http.Error(w, "Journal belongs to another channel", http.StatusConflict)
			return
		}
		if ledger.Dispatching {
			http.Error(w, "Inference outcome is unconfirmed; this request will not be dispatched again", http.StatusConflict)
			return
		}
		next := ledger
		switch input.Action {
		case "read":
			if next.ID == "" {
				http.Error(w, "No metered usage for this channel", http.StatusNotFound)
				return
			}
		case "quote":
			if next.ID == "" && os.Getenv("DOCKBENCH_STELLAR_HOSTING_METER") == "1" {
				meter, err := readHostingMeter(filepath.Join(filepath.Dir(path), "hosting-meter.json"))
				amount, valid := hostingCharge(meter.Seconds, meter.Tariff)
				if err != nil || !valid || meter.Seconds < 1 || meter.Seconds > hostingLimitSeconds {
					http.Error(w, "Verified running time is unavailable", http.StatusConflict)
					return
				}
				next.Channel, next.ID, next.Model = input.Channel, id(), hostingProduct
				next.Seconds, next.Amount, next.HostingTariff = meter.Seconds, amount, meter.Tariff
			} else if next.ID == "" {
				next.Channel, next.ID, next.Model = input.Channel, id(), provider.model
				prompt := "Give one short tip for keeping API costs predictable."
				if data, readErr := os.ReadFile(filepath.Join(filepath.Dir(path), "chat-input.json")); readErr == nil {
					if json.Unmarshal(data, &prompt) != nil || strings.TrimSpace(prompt) == "" || len(prompt) > 1024 {
						http.Error(w, "Invalid demo chat input", http.StatusBadRequest)
						return
					}
				} else if !errors.Is(readErr, os.ErrNotExist) {
					http.Error(w, "Could not load demo chat input", http.StatusInternalServerError)
					return
				}
				// Dispatch only after recording the irreversible provider attempt.
				// On an ambiguous outcome, preserve the journal for reconciliation.
				next.Dispatching = true
				if err := saveStellarJSON(path, next); err != nil {
					http.Error(w, "Could not reserve inference", http.StatusInternalServerError)
					return
				}
				ledger = next
				var err error
				if stream {
					preview := filepath.Join(filepath.Dir(path), "preview.json")
					if err := saveStellarJSON(preview, ""); err != nil {
						http.Error(w, "Could not initialize inference preview", http.StatusInternalServerError)
						return
					}
					next.Reply, next.Usage, err = provider.streamStellar(r.Context(), prompt, func(text string) error {
						return saveStellarJSON(preview, text)
					})
				} else {
					var completion meteredCompletion
					completion, err = provider.completeMetered(r.Context(), []chatMessage{{Role: "user", Content: prompt}})
					next.Reply, next.Usage, next.FinishReason = completion.Text, completion.Usage, completion.FinishReason
				}
				if err != nil || !next.Usage.valid() {
					http.Error(w, "Live inference or usage failed", http.StatusBadGateway)
					return
				}
				next.Amount = next.Usage.Input*stellarDemoInputRate + next.Usage.Output*stellarDemoOutputRate
				if !stellarDemoUsagePriced(next.Usage, next.Amount) {
					http.Error(w, "Quote out of bounds", http.StatusConflict)
					return
				}
				next.Dispatching = false
			}
		case "paid":
			if next.ID == "" || strings.TrimSpace(input.Receipt) == "" || (next.Receipt != "" && next.Receipt != input.Receipt) {
				http.Error(w, "Receipt conflicts with journal", http.StatusConflict)
				return
			}
			next.Receipt = input.Receipt
		case "settled":
			if next.Receipt == "" || !stellarHashPattern.MatchString(input.CloseHash) || (next.Close != "" && next.Close != input.CloseHash) {
				http.Error(w, "Settlement conflicts with journal", http.StatusConflict)
				return
			}
			next.Close = input.CloseHash
		default:
			http.Error(w, "Invalid action", http.StatusBadRequest)
			return
		}
		if next != ledger {
			if err := saveStellarJSON(path, next); err != nil {
				http.Error(w, "Could not persist journal", http.StatusInternalServerError)
				return
			}
			ledger = next
		}
		respond(w, http.StatusOK, ledger)
	})
	return mux, nil
}
