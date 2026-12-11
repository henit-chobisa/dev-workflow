package main

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/kdlbs/kandev/pluginsdk"
)

// The show_table agent tool: an agent asks Kandev to put a table (or a read-only
// query on it) in front of the person. The plugin has no push to the browser, so
// each request waits in a per-task queue until that task's screen collects it.

const showTTL = 10 * time.Minute

// readOnlySQL admits only statements that read. Anything else is refused before it
// can reach the person's database, since the tab runs the SQL as soon as it opens.
var readOnlySQL = regexp.MustCompile(`(?is)^\s*(select|with|explain|show|pragma\s+table_info|table)\b`)

type showRequest struct {
	ID     string    `json:"id"`
	ConnID string    `json:"conn_id"`
	Schema string    `json:"schema"`
	Table  string    `json:"table"`
	SQL    string    `json:"sql,omitempty"`
	At     time.Time `json:"at"`
}

type showQueue struct {
	mu     sync.Mutex
	byTask map[string][]showRequest
	recent map[string]time.Time // request keys seen lately: one tool call opens one tab
}

const showDedupe = 10 * time.Second

// push queues a request unless the same call, or the same table and SQL for the same
// task, arrived in the last few seconds (a repeated delivery must not open a second tab).
func (q *showQueue) push(task, invocation string, r showRequest) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	now := time.Now()
	for k, at := range q.recent {
		if now.Sub(at) > showDedupe {
			delete(q.recent, k)
		}
	}
	content := task + "\x00" + r.ConnID + "\x00" + r.Schema + "\x00" + r.Table + "\x00" + r.SQL
	keys := []string{content}
	if invocation != "" {
		keys = append(keys, "call\x00"+invocation)
	}
	for _, k := range keys {
		if _, dup := q.recent[k]; dup {
			return false
		}
	}
	for _, k := range keys {
		q.recent[k] = now
	}
	q.byTask[task] = append(q.byTask[task], r)
	return true
}

// take hands over and clears a task's waiting requests, dropping stale ones.
func (q *showQueue) take(task string) []showRequest {
	q.mu.Lock()
	defer q.mu.Unlock()
	out := []showRequest{}
	for _, r := range q.byTask[task] {
		if time.Since(r.At) < showTTL {
			out = append(out, r)
		}
	}
	delete(q.byTask, task)
	return out
}

func toolError(msg string) *pluginsdk.AgentToolResult {
	return &pluginsdk.AgentToolResult{Text: msg, IsError: true}
}

func (p *dbPlugin) InvokeAgentTool(ctx context.Context, req *pluginsdk.AgentToolRequest) (*pluginsdk.AgentToolResult, error) {
	if req.Name != "show_table" {
		return toolError("unknown tool " + req.Name), nil
	}
	task := req.Context.TaskID
	if task == "" {
		return toolError("show_table works only inside a task."), nil
	}
	str := func(k string) string { s, _ := req.Arguments[k].(string); return strings.TrimSpace(s) }
	connName, tableArg, sqlText := str("connection"), str("table"), str("sql")

	items := p.load(ctx)
	names := make([]string, 0, len(items))
	var conn *Conn
	for i := range items {
		names = append(names, items[i].Name)
		if strings.EqualFold(items[i].Name, connName) {
			conn = &items[i]
		}
	}
	if conn == nil {
		return toolError(fmt.Sprintf("No saved database connection named %q. Saved connections: %s.", connName, strings.Join(names, ", "))), nil
	}
	if sqlText != "" && !readOnlySQL.MatchString(sqlText) {
		return toolError("show_table runs only read-only SQL (select, with, explain, show). Ask the person to run changes themselves."), nil
	}

	schema, name := "", tableArg
	if i := strings.LastIndex(tableArg, "."); i > 0 {
		schema, name = tableArg[:i], tableArg[i+1:]
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	db, err := p.open(ctx, *conn)
	if err != nil {
		return toolError("Could not connect to " + conn.Name + ": " + err.Error()), nil
	}
	t, err := findTable(ctx, db, conn.Driver, schema, name)
	if err != nil && schema == "public" {
		t, err = findTable(ctx, db, conn.Driver, "", name)
	}
	if err != nil {
		return toolError(fmt.Sprintf("No table %q in %s.", tableArg, conn.Name)), nil
	}

	p.shows.push(task, req.InvocationID, showRequest{ID: newID(), ConnID: conn.ID, Schema: t.Schema, Table: t.Name, SQL: sqlText, At: time.Now()})
	what := "the table " + tableArg
	if sqlText != "" {
		what = "a query on " + tableArg
	}
	return &pluginsdk.AgentToolResult{
		Text: fmt.Sprintf("Opening %s from %s as a tab in the person's task. It appears within a few seconds while they have the task open.", what, conn.Name),
	}, nil
}
