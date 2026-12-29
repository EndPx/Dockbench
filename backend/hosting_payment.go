package main

import (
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
const hostingReserveLimit = 100_000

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
	return &hostingPilot{audience: audience, token: token, preview: preview, client: &http.Client{
		Timeout: 30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

func (h *hostingPilot) runtime(ctx context.Context, key, method string) (hostingRun, error) {
	var result hostingRun
	if !workloadKeyPattern.MatchString(key) {
		return result, errStellarWorkspaceOrder
	}
	request, err := http.NewRequestWithContext(ctx, method, hostingControlURL+"/workloads/"+key, nil)
	if err != nil {
		return result, err
	}
	request.Header.Set("X-Dockbench-Workload-Token", h.token)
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
	h.mu.Lock()
	defer h.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 35*time.Second)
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
	if r.Method == http.MethodPost {
		var body struct{}
		if !readJSON(w, r, &body) {
			return
		}
		var channel stellarEvidence
		if stage != "open" || json.Unmarshal(raw, &channel) != nil || channel.Recovery != "" ||
			channel.BudgetBaseUnits < hostingSecondRate*hostingLimitSeconds || !stellarHashPattern.MatchString(channel.FundingHash) {
			hostingActionError(w, errStellarWorkspaceOrder)
			return
		}
		method = http.MethodPut
	}
	run, err := h.runtime(ctx, key, method)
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
			run, err := h.runtime(ctx, key, http.MethodDelete)
			if err != nil {
				return err
			}
			if run.State == "running" || run.State == "provisioning" ||
				run.Seconds < 0 || run.Seconds > hostingLimitSeconds || run.Seconds*hostingSecondRate > scope.BudgetBaseUnits {
				return errStellarWorkspaceOrder
			}
			if run.Seconds > 0 {
				meter := filepath.Join(a.stellarRunner.root, key, "hosting-meter.json")
				if err := saveHostingSeconds(meter, run.Seconds); err != nil {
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

func saveHostingSeconds(path string, seconds int64) error {
	data, err := os.ReadFile(path)
	if err == nil {
		var recorded int64
		if json.Unmarshal(data, &recorded) != nil || recorded != seconds {
			return errors.New("hosting usage conflicts with the recorded value")
		}
		return nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return saveStellarJSON(path, seconds)
}

func (l stellarDemoLedger) priced() bool {
	if l.Seconds == 0 {
		return stellarDemoUsagePriced(l.Usage, l.Amount)
	}
	return l.Model == hostingProduct && l.Usage == (tokenUsage{}) && l.Seconds > 0 &&
		l.Seconds <= hostingRecordedLimitSeconds && l.Amount == l.Seconds*hostingSecondRate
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
