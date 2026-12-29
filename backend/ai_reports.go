package main

import (
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

const chargedAIRequests = `FROM ai_requests r
	JOIN ledger l ON l.user_id=r.user_id AND l.reference_id=r.id AND l.kind='ai_charge'
	LEFT JOIN ai_api_keys k ON k.id=r.api_key_id AND k.user_id=r.user_id
	WHERE r.user_id=$1 AND r.status='completed'`
const usageCost = `-COALESCE(l.delta_subcredits, l.delta::bigint*$2)`

type usageTotals struct {
	Requests int64 `json:"requests"`
	Input    int64 `json:"input"`
	Output   int64 `json:"output"`
	Cost     int64 `json:"costSubcredits"`
}

type usageBucket struct {
	Label string     `json:"label"`
	Model string     `json:"model"`
	Key   string     `json:"key"`
	Hour  *time.Time `json:"hour"`
	usageTotals
}

func usageRange(r *http.Request) (time.Time, time.Time, bool) {
	q := r.URL.Query()
	now := time.Now().UTC()
	if q.Get("from") != "" || q.Get("to") != "" {
		from, fromErr := time.Parse(time.DateOnly, q.Get("from"))
		to, toErr := time.Parse(time.DateOnly, q.Get("to"))
		end := to.AddDate(0, 0, 1)
		valid := fromErr == nil && toErr == nil && end.After(from) && end.Sub(from) <= 90*24*time.Hour
		return from, end, valid
	}
	days, err := strconv.Atoi(q.Get("days"))
	return now.AddDate(0, 0, -days), now, err == nil && days >= 1 && days <= 90
}

func (a *app) aiUsageReport(w http.ResponseWriter, r *http.Request, uid string) {
	query := r.URL.Query()
	w.Header().Set("Cache-Control", "no-store")
	if query.Get("view") == "summary" {
		var all, recent usageTotals
		err := a.db.QueryRow(r.Context(), `SELECT
			count(*), COALESCE(sum(r.input_tokens),0), COALESCE(sum(r.output_tokens),0),
			COALESCE(sum(`+usageCost+`),0),
			count(*) FILTER(WHERE r.created_at >= now()-interval '24 hours'),
			COALESCE(sum(r.input_tokens) FILTER(WHERE r.created_at >= now()-interval '24 hours'),0),
			COALESCE(sum(r.output_tokens) FILTER(WHERE r.created_at >= now()-interval '24 hours'),0),
			COALESCE(sum(`+usageCost+`) FILTER(WHERE r.created_at >= now()-interval '24 hours'),0)
			`+chargedAIRequests, uid, int64(subcreditsPerCredit)).Scan(
			&all.Requests, &all.Input, &all.Output, &all.Cost,
			&recent.Requests, &recent.Input, &recent.Output, &recent.Cost)
		if err != nil {
			internal(w, err)
			return
		}
		respond(w, 200, map[string]usageTotals{"all": all, "recent": recent})
		return
	}

	from, to, valid := usageRange(r)
	key, model := query.Get("keyId"), query.Get("model")
	if !valid || (key != "" && !workloadKeyPattern.MatchString(key)) || len(model) > 180 {
		problem(w, 400, "Invalid usage filters.")
		return
	}
	filter := ` AND r.created_at >= $3 AND r.created_at < $4
		AND ($5='' OR r.api_key_id=$5) AND ($6='' OR r.model ILIKE '%'||$6||'%')`
	args := []any{uid, int64(subcreditsPerCredit), from, to, key, model}
	counts := `, count(*), COALESCE(sum(r.input_tokens),0), COALESCE(sum(r.output_tokens),0), COALESCE(sum(` + usageCost + `),0) `
	var statement string
	limit := 1000
	switch query.Get("view") {
	case "models":
		statement = `SELECT COALESCE(r.model,'Unknown'), '', '', NULL::timestamptz`+counts+chargedAIRequests+filter+
			` GROUP BY r.model ORDER BY 8 DESC,1 LIMIT 1001`
	case "keys":
		filter += ` AND r.api_key_id IS NOT NULL`
		statement = `SELECT COALESCE(k.name,'Unknown'), '', COALESCE(k.id,''), NULL::timestamptz`+counts+chargedAIRequests+filter+
			` GROUP BY k.id,k.name ORDER BY 8 DESC,1,3 LIMIT 1001`
	case "hours":
		page, pageErr := strconv.Atoi(query.Get("page"))
		limit, _ = strconv.Atoi(query.Get("limit"))
		if pageErr != nil || page < 1 || page > 1000 || (limit != 10 && limit != 20 && limit != 50) {
			problem(w, 400, "Invalid usage page.")
			return
		}
		statement = `SELECT COALESCE(k.name,'Workspace'), COALESCE(r.model,'Unknown'), COALESCE(k.id,''),
			date_trunc('hour',r.created_at)`+counts+chargedAIRequests+filter+
			` GROUP BY 1,2,3,4 ORDER BY 4 DESC,2,3 LIMIT $7 OFFSET $8`
		args = append(args, limit+1, (page-1)*limit)
	default:
		problem(w, 400, "Invalid usage report.")
		return
	}
	rows, err := a.db.Query(r.Context(), statement, args...)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	result := make([]usageBucket, 0, min(32, limit))
	for rows.Next() {
		var item usageBucket
		if err := rows.Scan(&item.Label, &item.Model, &item.Key, &item.Hour,
			&item.Requests, &item.Input, &item.Output, &item.Cost); err != nil {
			internal(w, err)
			return
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, map[string]any{
		"items": result[:min(limit, len(result))], "hasMore": len(result) > limit,
		"from": from, "to": to,
	})
}
