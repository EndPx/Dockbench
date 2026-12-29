package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
)

func (p aiProvider) streamStellar(ctx context.Context, prompt string, publish func(string) error) (string, tokenUsage, error) {
	var usage tokenUsage
	body, err := json.Marshal(map[string]any{
		"model": p.model, "messages": []chatMessage{{Role: "user", Content: prompt}},
		"stream": true, "stream_options": map[string]bool{"include_usage": true},
		"max_tokens": maxOutputTokens,
	})
	if err != nil {
		return "", usage, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return "", usage, err
	}
	request.Header.Set("Authorization", "Bearer "+p.key)
	request.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: providerTimeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return "", usage, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK || !strings.HasPrefix(response.Header.Get("Content-Type"), "text/event-stream") {
		return "", usage, errors.New("provider did not return an inference stream")
	}
	const maxBytes = 512 << 10
	events := bufio.NewScanner(io.LimitReader(response.Body, maxBytes))
	var answer strings.Builder
	var lastPublish time.Time
	for events.Scan() {
		data, ok := strings.CutPrefix(events.Text(), "data:")
		if !ok {
			continue
		}
		data = strings.TrimSpace(data)
		if data == "[DONE]" {
			if !usage.valid() || strings.TrimSpace(answer.String()) == "" {
				return "", usage, errors.New("inference stream ended without valid final usage")
			}
			return answer.String(), usage, nil
		}
		var chunk struct {
			Choices []struct {
				Delta struct{ Content string }
			}
			Usage *tokenUsage
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return "", usage, err
		}
		if chunk.Usage != nil {
			usage = *chunk.Usage
		}
		if len(chunk.Choices) > 0 && chunk.Choices[0].Delta.Content != "" {
			answer.WriteString(chunk.Choices[0].Delta.Content)
			if time.Since(lastPublish) >= 100*time.Millisecond {
				if err := publish(answer.String()); err != nil {
					return "", usage, err
				}
				lastPublish = time.Now()
			}
		}
	}
	return "", usage, errors.New("inference stream ended before completion")
}
