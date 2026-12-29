package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const stellarChatModel = "qwen2.5-0.5b-instruct"

func (a *app) stellarChatCompletion(w http.ResponseWriter, r *http.Request) {
	messagesFormat := r.URL.Path == "/v1/messages"
	apiError := func(status int, code, message string) {
		if !messagesFormat {
			openAIError(w, status, code, message)
			return
		}
		kind := "invalid_request_error"
		switch status {
		case http.StatusUnauthorized:
			kind = "authentication_error"
		case http.StatusForbidden:
			kind = "permission_error"
		case http.StatusBadGateway:
			kind = "api_error"
		}
		respond(w, status, map[string]any{"type": "error", "error": map[string]string{"type": kind, "message": message}})
	}
	authorization := r.Header.Get("Authorization")
	if messagesFormat && authorization == "" {
		authorization = "Bearer " + r.Header.Get("x-api-key")
	}
	if subtle.ConstantTimeCompare([]byte(authorization), []byte("Bearer "+a.stellarRunner.chatKey)) != 1 {
		apiError(http.StatusUnauthorized, "INVALID_API_KEY", "A scoped Stellar demo key is required.")
		return
	}
	if messagesFormat && r.Header.Get("anthropic-version") != "2023-06-01" {
		apiError(http.StatusBadRequest, "INVALID_VERSION", "Use anthropic-version: 2023-06-01.")
		return
	}
	type message struct {
		Role    string
		Content json.RawMessage
	}
	var input struct {
		Model              string
		Messages           []message
		Input              json.RawMessage
		Stream             bool
		PreviousResponseID string `json:"previous_response_id"`
	}
	limit := int64(128 << 10)
	if r.URL.Path == "/v1/responses" || messagesFormat {
		limit = 1 << 20
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(&input); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			apiError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", "The chat request exceeds the supported body size.")
			return
		}
		apiError(http.StatusBadRequest, "INVALID_MODEL_OR_REQUEST", "Use the configured Qwen model and a valid text request.")
		return
	}
	if input.Model != stellarChatModel {
		apiError(http.StatusBadRequest, "INVALID_MODEL_OR_REQUEST", "Use the configured Qwen model and a valid text request.")
		return
	}
	// Each paid inference sends only the final user message to the model.
	var prompt string
	if r.URL.Path == "/v1/responses" {
		if input.PreviousResponseID != "" {
			apiError(http.StatusBadRequest, "INVALID_PROMPT", "Send the next prompt as input without previous_response_id.")
			return
		}
		if json.Unmarshal(input.Input, &prompt) != nil && json.Unmarshal(input.Input, &input.Messages) != nil {
			apiError(http.StatusBadRequest, "INVALID_PROMPT", "Provide Responses input as text or a message list.")
			return
		}
	}
	if len(input.Messages) > 0 && input.Messages[len(input.Messages)-1].Role == "user" {
		content := input.Messages[len(input.Messages)-1].Content
		if json.Unmarshal(content, &prompt) != nil {
			var parts []struct{ Type, Text string }
			if json.Unmarshal(content, &parts) == nil && len(parts) == 1 &&
				(parts[0].Type == "text" || (r.URL.Path == "/v1/responses" && parts[0].Type == "input_text")) {
				prompt = parts[0].Text
			}
		}
	}
	prompt = strings.TrimSpace(prompt)
	if prompt == "" || len(prompt) > 1024 {
		apiError(http.StatusBadRequest, "INVALID_PROMPT", "Send one user message of at most 1024 bytes.")
		return
	}
	requestKey := r.Header.Get("Idempotency-Key")
	if requestKey != "" && !requestKeyPattern.MatchString(requestKey) {
		apiError(http.StatusBadRequest, "INVALID_IDEMPOTENCY_KEY", "Use an idempotency key with 16–64 letters, numbers, hyphens or underscores.")
		return
	}
	var uid string
	err := a.db.QueryRow(r.Context(), "SELECT id FROM users WHERE email=$1", a.stellarRunner.email).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(http.StatusForbidden, "DEMO_ACCOUNT_REQUIRED", "The scoped demo account is unavailable.")
		return
	}
	if err != nil {
		apiError(http.StatusBadGateway, "STELLAR_INFERENCE_UNCONFIRMED", "The demo account could not be checked.")
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 65*time.Second)
	defer cancel()
	state := stellarWorkspaceState{}
	err = a.advanceStellarWorkspace(ctx, uid, "infer", prompt, requestKey, &state)
	switch {
	case errors.Is(err, errStellarWorkspaceBusy), errors.Is(err, errStellarWorkspaceOrder), errors.Is(err, errStellarChatConflict):
		apiError(http.StatusConflict, "STELLAR_SESSION_CONFLICT", err.Error())
		return
	case err != nil:
		log.Printf("Stellar scoped chat: %v", err)
		apiError(http.StatusBadGateway, "STELLAR_INFERENCE_UNCONFIRMED", "Inference metering could not be confirmed.")
		return
	}
	var evidence stellarEvidence
	if json.Unmarshal(state.Chat, &evidence) != nil || evidence.Model != stellarChatModel ||
		evidence.Asset != "MOCKUSDC" || !evidence.paymentAssetValid() || evidence.Receipt == "" || !evidence.Usage.valid() {
		apiError(http.StatusBadGateway, "STELLAR_INFERENCE_UNCONFIRMED", "The confirmed session receipt is invalid.")
		return
	}
	w.Header().Set("X-Request-Id", evidence.ID)
	switch r.URL.Path {
	case "/v1/responses":
		stellarResponses(w, evidence, input.Stream)
		return
	case "/v1/messages":
		stellarMessages(w, evidence, input.Stream)
		return
	}
	usage := map[string]int64{
		"prompt_tokens": evidence.Usage.Input, "completion_tokens": evidence.Usage.Output,
		"total_tokens": evidence.Usage.Input + evidence.Usage.Output,
	}
	result := map[string]any{"id": evidence.ID, "model": evidence.Model, "created": time.Now().Unix()}
	if !input.Stream {
		result["object"], result["usage"] = "chat.completion", usage
		result["choices"] = []any{map[string]any{"index": 0, "finish_reason": "stop",
			"message": map[string]string{"role": "assistant", "content": evidence.Reply}}}
		respond(w, http.StatusOK, result)
		return
	}
	// Publish only after the actual provider usage and MPP voucher are
	// recorded. No success or usage is emitted for a failed payment.
	w.Header().Set("Content-Type", "text/event-stream")
	result["object"] = "chat.completion.chunk"
	send := func(choices []any, measured any) {
		result["choices"], result["usage"] = choices, measured
		data, _ := json.Marshal(result)
		fmt.Fprintf(w, "data: %s\n\n", data)
		_ = http.NewResponseController(w).Flush()
	}
	send([]any{map[string]any{"index": 0, "delta": map[string]string{"role": "assistant", "content": evidence.Reply}, "finish_reason": nil}}, nil)
	send([]any{map[string]any{"index": 0, "delta": map[string]string{}, "finish_reason": "stop"}}, nil)
	send([]any{}, usage)
	fmt.Fprint(w, "data: [DONE]\n\n")
}
