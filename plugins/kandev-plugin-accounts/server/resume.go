package main

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/kdlbs/kandev/pluginsdk"
)

// failedTurn is a session whose turn failed while its account was at its limit.
type failedTurn struct {
	WorkspaceID, TaskID, SessionID string
	At                             time.Time
}

// pendingResumes collects failed turns until the account switch has happened.
type pendingResumes struct {
	mu    sync.Mutex
	items map[string]failedTurn
}

func (r *pendingResumes) add(t failedTurn) {
	if t.SessionID == "" || t.TaskID == "" {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.items == nil {
		r.items = map[string]failedTurn{}
	}
	r.items[t.SessionID] = t
}

func (r *pendingResumes) take() []failedTurn {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]failedTurn, 0, len(r.items))
	for _, t := range r.items {
		if time.Since(t.At) < 2*time.Hour {
			out = append(out, t)
		}
	}
	r.items = nil
	return out
}

// findString looks for the first string value under any of keys, at any depth.
func findString(v any, keys ...string) string {
	switch x := v.(type) {
	case map[string]any:
		for _, k := range keys {
			if s, ok := x[k].(string); ok && s != "" {
				return s
			}
		}
		for _, child := range x {
			if s := findString(child, keys...); s != "" {
				return s
			}
		}
	case []any:
		for _, child := range x {
			if s := findString(child, keys...); s != "" {
				return s
			}
		}
	}
	return ""
}

func turnFromEvent(e *pluginsdk.Event) failedTurn {
	ws := e.WorkspaceID
	if ws == "" {
		ws = findString(e.Payload, "workspace_id", "workspaceId")
	}
	return failedTurn{
		WorkspaceID: ws,
		TaskID:      findString(e.Payload, "task_id", "taskId"),
		SessionID:   findString(e.Payload, "session_id", "sessionId"),
		At:          time.Now(),
	}
}

// resume restarts one interrupted session through Kandev's own recovery path
// (the agent starts again through the launcher, so on the active account) and
// sends it "continue", like the chat's Dismiss and continue.
func resume(ctx context.Context, host pluginsdk.Host, t failedTurn) error {
	return resumeWith(ctx, host, t, "continue")
}

func resumeWith(ctx context.Context, host pluginsdk.Host, t failedTurn, text string) error {
	exact, ok := pluginsdk.HostV2(host)
	if !ok {
		return fmt.Errorf("this Kandev has no Host v2")
	}
	queries, ok := pluginsdk.HostExactQueries(host)
	if !ok {
		return fmt.Errorf("exact session reads are unsupported")
	}
	exec, ok := pluginsdk.HostExecutionCommands(host)
	if !ok {
		return fmt.Errorf("execution commands are unsupported")
	}
	capCtx, err := exact.GetCapabilityContext(ctx, t.WorkspaceID)
	if err != nil {
		return fmt.Errorf("reading the workspace grant: %w", err)
	}
	page, err := queries.ListSessions(ctx, pluginsdk.ExactSessionQuery{
		RequestID: "accounts-read-" + t.SessionID, WorkspaceID: t.WorkspaceID,
		Filter: pluginsdk.SessionFilter{TaskIDs: []string{t.TaskID}}, Page: pluginsdk.ExactReadPage{Limit: 50},
	})
	if err != nil {
		return fmt.Errorf("reading the session: %w", err)
	}
	var obs *pluginsdk.ExactSessionObservation
	for i := range page.Items {
		if page.Items[i].Session.ID == t.SessionID {
			obs = &page.Items[i]
		}
	}
	if obs == nil {
		return fmt.Errorf("session %s not found", t.SessionID)
	}
	key := fmt.Sprintf("accounts-resume-%s-%d", t.SessionID, t.At.Unix())
	res, _, err := exec.RecoverSession(ctx, pluginsdk.ExactSessionRecoveryCommand{
		ExactTaskExecutionCommand: pluginsdk.ExactTaskExecutionCommand{
			RequestID: key, WorkspaceID: t.WorkspaceID, TaskID: t.TaskID, SessionID: t.SessionID,
			ExpectedSessionResourceVersion: obs.ResourceVersion, ExpectedExecutionID: obs.ExecutionID,
			IdempotencyKey: key, ApprovalRevision: capCtx.ApprovalRevision, ManifestDigest: capCtx.ManifestDigest,
		},
		Action: "resume",
	})
	if err != nil {
		return fmt.Errorf("recover session: %w", err)
	}
	status := ""
	if res != nil {
		status = fmt.Sprintf("%v %s", res.Status, res.Reason)
	}
	log.Printf("accounts: recover %s: %s (state %s, execution %q)", t.SessionID, status, obs.Session.State, obs.ExecutionID)
	time.Sleep(3 * time.Second)
	if _, err := host.Messages().Send(ctx, t.TaskID, t.SessionID, text); err != nil {
		return fmt.Errorf("sending continue (recovery said %s): %w", status, err)
	}
	return nil
}

// resumeAll resumes every recorded failed turn and returns a short summary.
func (p *accountsPlugin) resumeAll(ctx context.Context) string {
	host := p.Host()
	if host == nil {
		return ""
	}
	turns := p.pending.take()
	if len(turns) == 0 {
		return ""
	}
	time.Sleep(4 * time.Second) // let Kandev notice the stopped agents first
	ok, failed := 0, 0
	for _, t := range turns {
		if err := resume(ctx, host, t); err != nil {
			failed++
			log.Printf("accounts: resume %s failed: %v", t.SessionID, err)
			continue
		}
		ok++
	}
	switch {
	case failed == 0:
		return fmt.Sprintf(" Resumed %d chat(s).", ok)
	case ok == 0:
		return fmt.Sprintf(" Could not resume %d chat(s): press Dismiss and continue there.", failed)
	default:
		return fmt.Sprintf(" Resumed %d chat(s); %d need Dismiss and continue.", ok, failed)
	}
}
