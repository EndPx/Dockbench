package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const hostingLimitSeconds = 30 * 60
const hostingSecondRate = 1000 // Legacy tariff for existing runs and receipts.
const hostingDailyRate = 10_000_000
const hostingDaySeconds = 86_400
const hostingDailyTariff = "daily-v1"

func hostingCharge(seconds int64, tariff string) (int64, bool) {
	if seconds < 0 {
		return 0, false
	}
	switch tariff {
	case "":
		if seconds <= hostingRecordedLimitSeconds {
			return seconds * hostingSecondRate, true
		}
	case hostingDailyTariff:
		if seconds <= hostingDaySeconds {
			return seconds * hostingDailyRate / hostingDaySeconds, true
		}
	}
	return 0, false
}
const hostingProduct = "Container Hosting"
const hostingImage = "sha256:682870b88e2e7937c58ef94b49642c7f2e9ac5e3bcfb5006a2b45d437719e591"

type hostingRun struct {
	State           string    `json:"state"`
	Image           string    `json:"image,omitempty"`
	Port            int       `json:"port,omitempty"`
	ReadyAt         time.Time `json:"readyAt,omitempty"`
	EndedAt         time.Time `json:"endedAt,omitempty"`
	Seconds         int64     `json:"seconds"`
	Preview         string    `json:"preview,omitempty"`
	Tariff          string    `json:"tariff,omitempty"`
	ChargeBaseUnits *int64    `json:"chargeBaseUnits,omitempty"`
}

func runHostingEntrypoint(command []string) error {
	if len(command) == 0 {
		command = []string{"/qa-app"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), hostingLimitSeconds*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil && ctx.Err() == nil {
		return err
	}
	return nil
}

func hostingBillableSeconds(ready, ended time.Time) int64 {
	if ready.IsZero() || ended.IsZero() || !ended.After(ready) {
		return 0
	}
	return min(int64(ended.Sub(ready)/time.Second), int64(hostingLimitSeconds))
}

func hostingWithinRuntime(run hostingRun, now time.Time) bool {
	return run.State == "running" && !run.ReadyAt.IsZero() &&
		now.Before(run.ReadyAt.Add(hostingLimitSeconds*time.Second))
}

func (w *workloadWorker) hostingPath(key string) string {
	return filepath.Join(w.hostingDir, key+".json")
}

func (w *workloadWorker) readHostingRun(key string) (hostingRun, error) {
	var run hostingRun
	data, err := os.ReadFile(w.hostingPath(key))
	if errors.Is(err, os.ErrNotExist) {
		return hostingRun{State: "idle"}, nil
	}
	if err != nil {
		return run, err
	}
	err = json.Unmarshal(data, &run)
	return run, err
}

func (w *workloadWorker) observeHosting(ctx context.Context, key, name string, run hostingRun) (hostingRun, error) {
	if run.State != "running" && run.State != "provisioning" {
		return run, nil
	}
	raw, err := w.docker(ctx, "inspect", "--format", "{{json .State}}", name)
	if err != nil {
		if strings.Contains(err.Error(), "No such object") || strings.Contains(err.Error(), "No such container") {
			run.State = "failed"
			return run, saveStellarJSON(w.hostingPath(key), run)
		}
		return run, err
	}
	var status struct {
		Running    bool
		FinishedAt time.Time
	}
	if err := json.Unmarshal(raw, &status); err != nil {
		return run, err
	}
	if status.Running && hostingWithinRuntime(run, time.Now()) {
		return run, nil
	}
	if status.Running {
		if _, err := w.docker(ctx, "stop", "--time", "1", name); err != nil {
			return run, err
		}
		raw, err = w.docker(ctx, "inspect", "--format", "{{json .State}}", name)
		if err != nil {
			return run, err
		}
		if err = json.Unmarshal(raw, &status); err != nil || status.Running || status.FinishedAt.IsZero() {
			return run, errors.New("hosting stop could not be confirmed")
		}
	}
	switch run.State {
	case "provisioning":
		run.State = "failed"
	case "running":
		run.State = "stopped"
		run.EndedAt = status.FinishedAt
		run.Seconds = hostingBillableSeconds(run.ReadyAt, run.EndedAt)
	}
	if err := saveStellarJSON(w.hostingPath(key), run); err != nil {
		return run, err
	}
	if _, err := w.docker(ctx, "rm", "-v", name); err != nil {
		return run, err
	}
	w.removeImageReference(ctx, run.Image)
	return run, nil
}

func (w *workloadWorker) hostingWorkload(input workloadInput) (workloadInput, error) {
	if input == (workloadInput{}) {
		return workloadInput{Image: w.pinned, Port: 8080}, nil
	}
	if !w.hostingRegistry || !input.valid() {
		return workloadInput{}, errors.New("invalid public registry workload")
	}
	if _, err := parsePinnedPublicImageReference(input.Image); err != nil {
		return workloadInput{}, errors.New("a registry workload must be pinned to a digest")
	}
	return input, nil
}

func (w *workloadWorker) hostingControl(response http.ResponseWriter, r *http.Request, key, name string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 70*time.Second)
	defer cancel()
	run, err := w.readHostingRun(key)
	if err == nil {
		run, err = w.observeHosting(ctx, key, name, run)
	}
	if err != nil {
		problem(response, 502, "Hosting runtime state is unavailable.")
		return
	}
	switch r.Method {
	case http.MethodGet:
	case http.MethodPut:
		input := workloadInput{}
		if r.ContentLength != 0 && !readJSON(response, r, &input, "image?", "port?") {
			return
		}
		input, err = w.hostingWorkload(input)
		if err != nil {
			problem(response, 400, err.Error())
			return
		}
		if run.State != "idle" && run.Image != "" && (run.Image != input.Image || run.Port != input.Port) {
			problem(response, 409, "This channel already belongs to a different container.")
			return
		}
		if run.State == "idle" {
			active, err := w.docker(ctx, "ps", "-q", "--filter", "label="+w.label)
			if err != nil {
				problem(response, 502, "Hosting capacity is unavailable.")
				return
			}
			if len(strings.Fields(string(active))) != 0 {
				problem(response, 409, "The hosting slot is in use. Try again shortly.")
				return
			}
			run = hostingRun{State: "provisioning", Image: input.Image, Port: input.Port, Tariff: hostingDailyTariff}
			if err := saveStellarJSON(w.hostingPath(key), run); err != nil {
				internal(response, err)
				return
			}
			if err := w.start(ctx, name, input); err != nil {
				run.State = "failed"
			} else {
				run.State, run.ReadyAt = "running", time.Now().UTC()
			}
			if err := saveStellarJSON(w.hostingPath(key), run); err != nil {
				internal(response, err)
				return
			}
		}
	case http.MethodDelete:
		if run.State == "running" {
			if _, err := w.docker(ctx, "stop", "--time", "1", name); err != nil {
				problem(response, 502, "Container stop could not be confirmed.")
				return
			}
			run, err = w.observeHosting(ctx, key, name, run)
			if err != nil || run.State != "stopped" {
				problem(response, 502, "Container stop could not be confirmed.")
				return
			}
		}
	default:
		response.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	respond(response, 200, run)
}

func (w *workloadWorker) reapHosting(ctx context.Context) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	names, err := w.docker(ctx, "ps", "-a", "--filter", "label="+w.label, "--format", "{{.Names}}")
	if err != nil {
		return err
	}
	for _, name := range strings.Fields(string(names)) {
		key, ok := strings.CutPrefix(name, w.prefix)
		if !ok || !workloadKeyPattern.MatchString(key) {
			continue
		}
		run, err := w.readHostingRun(key)
		if err != nil {
			return err
		}
		if run.State == "idle" || run.State == "failed" || run.State == "stopped" {
			if _, err := w.docker(ctx, "rm", "-f", "-v", name); err != nil {
				return err
			}
			continue
		}
		if _, err := w.observeHosting(ctx, key, name, run); err != nil {
			return err
		}
	}
	return nil
}
