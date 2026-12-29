package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

func stellarEvent(w http.ResponseWriter, event string, body map[string]any) {
	data, _ := json.Marshal(body)
	fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
	_ = http.NewResponseController(w).Flush()
}

func stellarResponses(w http.ResponseWriter, evidence stellarEvidence, stream bool) {
	responseID, messageID := "resp_"+evidence.ID, "msg_"+evidence.ID
	part := map[string]any{"type": "output_text", "text": evidence.Reply, "annotations": []any{}, "logprobs": []any{}}
	item := func(status string, content []any) map[string]any {
		return map[string]any{"id": messageID, "type": "message", "role": "assistant", "status": status, "content": content}
	}
	finished := item("completed", []any{part})
	response := map[string]any{
		"id": responseID, "object": "response", "created_at": time.Now().Unix(), "model": evidence.Model,
		"status": "completed", "output": []any{finished}, "error": nil, "incomplete_details": nil,
		"usage": map[string]any{"input_tokens": evidence.Usage.Input, "output_tokens": evidence.Usage.Output,
			"total_tokens": evidence.Usage.Input + evidence.Usage.Output, "input_tokens_details": map[string]int{"cached_tokens": 0},
			"output_tokens_details": map[string]int{"reasoning_tokens": 0}},
	}
	if !stream {
		respond(w, http.StatusOK, response)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	sequence := 0
	send := func(event string, fields map[string]any) {
		fields["type"], fields["sequence_number"] = event, sequence
		sequence++
		stellarEvent(w, event, fields)
	}
	initial := map[string]any{"id": responseID, "object": "response", "created_at": response["created_at"],
		"model": evidence.Model, "status": "in_progress", "output": []any{}, "error": nil}
	send("response.created", map[string]any{"response": initial})
	send("response.output_item.added", map[string]any{"output_index": 0, "item": item("in_progress", []any{})})
	send("response.content_part.added", map[string]any{"item_id": messageID, "output_index": 0, "content_index": 0,
		"part": map[string]any{"type": "output_text", "text": "", "annotations": []any{}, "logprobs": []any{}}})
	send("response.output_text.delta", map[string]any{"item_id": messageID, "output_index": 0, "content_index": 0,
		"delta": evidence.Reply, "logprobs": []any{}})
	send("response.output_text.done", map[string]any{"item_id": messageID, "output_index": 0, "content_index": 0,
		"text": evidence.Reply, "logprobs": []any{}})
	send("response.content_part.done", map[string]any{"item_id": messageID, "output_index": 0, "content_index": 0, "part": part})
	send("response.output_item.done", map[string]any{"output_index": 0, "item": finished})
	send("response.completed", map[string]any{"response": response})
}

func stellarMessages(w http.ResponseWriter, evidence stellarEvidence, stream bool) {
	usage := map[string]int64{"input_tokens": evidence.Usage.Input, "output_tokens": evidence.Usage.Output}
	message := map[string]any{
		"id": "msg_" + evidence.ID, "type": "message", "role": "assistant", "model": evidence.Model,
		"content":     []any{map[string]string{"type": "text", "text": evidence.Reply}},
		"stop_reason": "end_turn", "stop_sequence": nil, "usage": usage,
	}
	if !stream {
		respond(w, http.StatusOK, message)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	send := func(event string, fields map[string]any) {
		fields["type"] = event
		stellarEvent(w, event, fields)
	}
	message["content"], message["stop_reason"] = []any{}, nil
	message["usage"] = map[string]int64{"input_tokens": evidence.Usage.Input, "output_tokens": 0}
	send("message_start", map[string]any{"message": message})
	send("content_block_start", map[string]any{"index": 0, "content_block": map[string]string{"type": "text", "text": ""}})
	send("content_block_delta", map[string]any{"index": 0, "delta": map[string]string{"type": "text_delta", "text": evidence.Reply}})
	send("content_block_stop", map[string]any{"index": 0})
	send("message_delta", map[string]any{"delta": map[string]any{"stop_reason": "end_turn", "stop_sequence": nil},
		"usage": map[string]int64{"output_tokens": evidence.Usage.Output}})
	send("message_stop", map[string]any{})
}
