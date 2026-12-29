package main

import (
	"net/http"
	"strings"
)

func (a *app) editAPIKey(w http.ResponseWriter, r *http.Request, uid string) {
	var input struct {
		Name             string `json:"name"`
		BudgetSubcredits *int64 `json:"budgetSubcredits"`
		Enabled          *bool  `json:"enabled"`
	}
	if !readJSON(w, r, &input, "name", "budgetSubcredits?", "enabled") {
		return
	}
	name := strings.TrimSpace(input.Name)
	if len(name) == 0 || len(name) > 80 || input.Enabled == nil {
		problem(w, 400, "Enter a key name and choose whether the key is enabled.")
		return
	}
	if input.BudgetSubcredits != nil && (*input.BudgetSubcredits <= 0 || *input.BudgetSubcredits > maxKeyBudgetSubcredits) {
		problem(w, 400, "Enter a positive API key budget within the supported credit range.")
		return
	}
	result, err := a.db.Exec(r.Context(), `UPDATE ai_api_keys SET name=$3,budget_subcredits=$4,
		disabled_at=CASE WHEN $5::boolean THEN NULL ELSE COALESCE(disabled_at,now()) END
		WHERE user_id=$1 AND id=$2 AND revoked_at IS NULL`, uid, r.PathValue("id"), name, input.BudgetSubcredits, *input.Enabled)
	if err != nil {
		internal(w, err)
		return
	}
	if result.RowsAffected() == 0 {
		problem(w, 404, "Active API key not found.")
		return
	}
	w.WriteHeader(204)
}
