package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

const hostingPilotAddr = "127.0.0.1:8131"
const hostingControlURL = "http://127.0.0.1:8196"
const hostingReserveLimit = 300_000
const hostingMinReserve = hostingLimitSeconds * hostingDailyRate / hostingDaySeconds
const hostingRegistryMaxBytes int64 = 128 << 20

func hostingRegistryEnabled() bool {
	return os.Getenv("DOCKBENCH_HOSTING_REGISTRY") == "1"
}

// The five-minute pilot issued receipts with a 315-second ceiling. Keep them
// valid when owners rotate sessions after returning to the standard runtime.
const hostingRecordedLimitSeconds = 315

type hostingAudience struct {
	owner       string
	allAccounts bool
}

func configureHostingAudience(owner, mode string) (hostingAudience, error) {
	if !workloadKeyPattern.MatchString(owner) || (mode != "" && mode != "0" && mode != "1") {
		return hostingAudience{}, errors.New("invalid hosting audience configuration")
	}
	return hostingAudience{owner: owner, allAccounts: mode == "1"}, nil
}

func (a hostingAudience) allows(uid string) bool {
	return workloadKeyPattern.MatchString(uid) && (a.allAccounts || uid == a.owner)
}

type hostingPilot struct {
	mu       sync.Mutex
	audience hostingAudience
	token   string
	preview string
	client  *http.Client
	registry *registryClient
}

func configureHostingPilot(a *app) (*hostingPilot, error) {
	if os.Getenv("DOCKBENCH_HOSTING_PILOT") != "1" {
		return nil, nil
	}
	token := os.Getenv("DOCKBENCH_HOSTING_WORKER_TOKEN")
	audience, err := configureHostingAudience(os.Getenv("DOCKBENCH_HOSTING_CANARY_OWNER"), os.Getenv("DOCKBENCH_HOSTING_ALL_ACCOUNTS"))
	if err != nil {
		return nil, err
	}
	preview := os.Getenv("DOCKBENCH_HOSTING_PREVIEW_ORIGIN")
	u, err := url.Parse(preview)
	if err != nil || u == nil || u.Scheme != "https" || u.Host == "" || u.User != nil ||
		preview != "https://"+u.Host || preview == a.origin || !strings.HasSuffix(u.Hostname(), ".instabox.tech") ||
		a.stellarOwners == nil || a.stellarPrivy == nil || len(token) < 32 {
		return nil, errors.New("hosting requires its dedicated owner-consent runtime and isolated preview")
	}
	hosting := &hostingPilot{audience: audience, token: token, preview: preview, client: &http.Client{
		Timeout: 75 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
	if hostingRegistryEnabled() {
		hosting.registry = newRegistryClient(hostingRegistryMaxBytes, defaultImageMaxLayers)
	}
	return hosting, nil
}

func (h *hostingPilot) runtime(ctx context.Context, key, method string, input workloadInput) (hostingRun, error) {
	var result hostingRun
	if !workloadKeyPattern.MatchString(key) {
		return result, errStellarWorkspaceOrder
	}
	var payload []byte
	if method == http.MethodPut {
		payload, _ = json.Marshal(input)
	}
	request, err := http.NewRequestWithContext(ctx, method, hostingControlURL+"/workloads/"+key, bytes.NewReader(payload))
	if err != nil {
		return result, err
	}
	request.Header.Set("X-Dockbench-Workload-Token", h.token)
	if method == http.MethodPut {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := h.client.Do(request)
	if err != nil {
		return result, err
	}
	defer response.Body.Close()
	if response.StatusCode == 409 {
		return result, errStellarWorkspaceBusy
	}
	if response.StatusCode != http.StatusOK {
		return result, errors.New("hosting runtime could not confirm the action")
	}
	if err = json.NewDecoder(http.MaxBytesReader(nil, response.Body, 8<<10)).Decode(&result); err != nil {
		return result, err
	}
	if result.State == "stopped" {
		charge, valid := hostingCharge(result.Seconds, result.Tariff)
		if !valid {
			return result, errors.New("invalid hosting charge")
		}
		result.ChargeBaseUnits = &charge
	}
	if result.State == "running" {
		expires := strconv.FormatInt(time.Now().Add(time.Minute).Unix(), 10)
		result.Preview = h.preview + "/p/" + key + "/" + expires + "/" + previewSignature(h.token, key, expires) + "/"
	}
	return result, nil
}

func hostingActionError(w http.ResponseWriter, err error) {
	if errors.Is(err, errStellarWorkspaceOrder) || errors.Is(err, errStellarWorkspaceBusy) {
		problem(w, 409, err.Error())
	} else {
		problem(w, 502, "Hosting action could not be confirmed. Check the session before retrying.")
	}
}

func (a *app) hostingRuntime(w http.ResponseWriter, r *http.Request, uid string) {
	h := a.hosting
	if h == nil || !h.audience.allows(uid) {
		problem(w, 404, "Hosting is unavailable.")
		return
	}
	if r.Method == http.MethodPost {
		if !h.mu.TryLock() {
			problem(w, 409, "A hosting action is already in progress.")
			return
		}
	} else {
		h.mu.Lock()
	}
	defer h.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 105*time.Second)
	defer cancel()
	var key, stage string
	var raw []byte
	err := a.db.QueryRow(ctx, "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&key, &stage, &raw)
	if r.Method == http.MethodGet && (errors.Is(err, pgx.ErrNoRows) || (err == nil && stage == "ready")) {
		respond(w, 200, hostingRun{State: "idle"})
		return
	}
	if err != nil {
		hostingActionError(w, err)
		return
	}
	method := http.MethodGet
	var input workloadInput
	if r.Method == http.MethodPost {
		if !readJSON(w, r, &input, "image?", "port?") {
			return
		}
		var channel stellarEvidence
		if stage != "open" || json.Unmarshal(raw, &channel) != nil || channel.Recovery != "" ||
			!stellarHashPattern.MatchString(channel.FundingHash) {
			hostingActionError(w, errStellarWorkspaceOrder)
			return
		}
		if channel.BudgetBaseUnits < hostingMinReserve {
			problem(w, 409, "This channel cannot cover the current time limit. Recover the unused deposit and open a new channel.")
			return
		}
		if input != (workloadInput{}) {
			if h.registry == nil {
				problem(w, 400, "Public registry hosting is unavailable.")
				return
			}
			if input.Port < 0 || input.Port > 65535 {
				problem(w, 400, "Enter an internal HTTP port from 1 to 65535.")
				return
			}
			ref, err := parsePublicImageReference(input.Image)
			if err != nil {
				problem(w, 400, "Use a tagged or digest-pinned image from docker.io, ghcr.io, or quay.io.")
				return
			}
			resolveCtx, stop := context.WithTimeout(ctx, 25*time.Second)
			resolved, err := h.registry.Resolve(resolveCtx, ref)
			stop()
			if err != nil {
				var resolveErr *imageResolveError
				if errors.As(err, &resolveErr) {
					problem(w, resolveErr.Status, resolveErr.Message, resolveErr.Code)
				} else {
					hostingActionError(w, err)
				}
				return
			}
			if input.Port == 0 {
				input.Port = resolved.ExposedTCPPort
				if input.Port == 0 {
					problem(w, 400, "Dockbench could not determine the image's HTTP port. Enter the internal HTTP port to continue.", "HOSTING_HTTP_PORT_REQUIRED")
					return
				}
			}
			input.Image = resolved.Ref
		}
		method = http.MethodPut
	}
	run, err := h.runtime(ctx, key, method, input)
	if err != nil {
		hostingActionError(w, err)
		return
	}
	respond(w, 200, run)
}

func (a *app) closeHosting(ctx context.Context, uid string, state *stellarWorkspaceState) error {
	h := a.hosting
	h.mu.Lock()
	defer h.mu.Unlock()
	var key, stage string
	var raw []byte
	err := a.db.QueryRow(ctx, "SELECT id,stage,payload FROM stellar_testnet_demo_sessions WHERE user_id=$1", uid).Scan(&key, &stage, &raw)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && stage == "ready") {
		return errStellarWorkspaceOrder
	}
	if err != nil {
		return err
	}
	if stage == "open" {
		var scope stellarEvidence
		if json.Unmarshal(raw, &scope) != nil {
			return errors.New("invalid hosting channel")
		}
		if scope.Recovery == "" {
			run, err := h.runtime(ctx, key, http.MethodDelete, workloadInput{})
			if err != nil {
				return err
			}
			charge, valid := hostingCharge(run.Seconds, run.Tariff)
			if run.State == "running" || run.State == "provisioning" ||
				!valid || run.Seconds > hostingLimitSeconds || charge > scope.BudgetBaseUnits {
				return errStellarWorkspaceOrder
			}
			if run.Seconds > 0 {
				meter := filepath.Join(a.stellarRunner.root, key, "hosting-meter.json")
				if err := saveHostingMeter(meter, hostingMeter{Seconds: run.Seconds, Tariff: run.Tariff}); err != nil {
					return err
				}
				if err := a.advanceStellarWorkspace(ctx, uid, "infer", "", "", state); err != nil {
					return err
				}
			}
		}
	}
	return a.advanceStellarWorkspace(ctx, uid, "close", "", "", state)
}

type hostingMeter struct {
	Seconds int64  `json:"seconds"`
	Tariff  string `json:"tariff,omitempty"`
}

func readHostingMeter(path string) (hostingMeter, error) {
	var meter hostingMeter
	data, err := os.ReadFile(path)
	if err != nil {
		return meter, err
	}
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) > 0 && trimmed[0] == '{' {
		err = json.Unmarshal(data, &meter)
	} else {
		err = json.Unmarshal(data, &meter.Seconds) // Legacy meter.
	}
	return meter, err
}

func saveHostingMeter(path string, meter hostingMeter) error {
	recorded, err := readHostingMeter(path)
	if err == nil {
		if recorded != meter {
			return errors.New("hosting usage conflicts with the recorded value")
		}
		return nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return saveStellarJSON(path, meter)
}

func (l stellarDemoLedger) priced() bool {
	if l.Seconds == 0 {
		return l.HostingTariff == "" && stellarDemoUsagePriced(l.Usage, l.Amount)
	}
	amount, valid := hostingCharge(l.Seconds, l.HostingTariff)
	return valid && l.Model == hostingProduct && l.Usage == (tokenUsage{}) && l.Amount == amount
}

func registerStellarGateway(mux *http.ServeMux, a *app) {
	g := a.aiStellar
	if g == nil || !g.requireOwnerConsent {
		return
	}
	base := "/api/ai/stellar"
	if g.hosting {
		base = "/api/hosting/stellar"
		mux.HandleFunc("GET "+base+"/session/runtime", a.stellarBrowserSession("/runtime"))
		mux.HandleFunc("POST "+base+"/session/start", a.stellarBrowserSession("/start"))
	}
	mux.HandleFunc("GET "+base+"/config", a.authorize(a.stellarPaymentConfig))
	mux.HandleFunc("GET "+base+"/settlements", a.stellarBrowserSession("/settlements"))
	mux.HandleFunc("POST "+base+"/session/next", a.stellarBrowserSession("/next"))
	mux.HandleFunc("GET "+base+"/session/quote", a.stellarBrowserSession("/quote"))
	mux.HandleFunc("GET "+base+"/session", a.stellarBrowserSession(""))
	mux.HandleFunc("POST "+base+"/session/open", a.stellarBrowserSession("/open"))
	mux.HandleFunc("GET "+base+"/session/consent", a.stellarBrowserSession("/consent"))
	mux.HandleFunc("POST "+base+"/session/consent", a.stellarBrowserSession("/consent"))
	mux.HandleFunc("POST "+base+"/session/close", a.stellarBrowserSession("/close"))
}

func hostingGatewayEnabled() bool {
	return strings.TrimSpace(os.Getenv("DOCKBENCH_HOSTING_GATEWAY")) == "1"
}
