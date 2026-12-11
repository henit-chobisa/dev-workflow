package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/kdlbs/kandev/pluginsdk"
)

const (
	pollEvery = 5 * time.Minute
	stateKey  = "accounts"
)

// accountsPlugin shows each Claude account's 5-hour and weekly usage, switches
// the active account by hand, and switches automatically before or when the
// active one hits its limit.
type accountsPlugin struct {
	pluginsdk.UnimplementedPlugin

	mu      sync.Mutex
	usages  []Usage
	fetched time.Time
	active  string
	auto    bool
	notice  string
	started bool
	pending pendingResumes
	logged  bool
}

var _ pluginsdk.Plugin = (*accountsPlugin)(nil)

// persisted is what survives a restart, kept in Host state (no tokens).
type persisted struct {
	Active string `json:"active"`
	Auto   bool   `json:"auto"`
	Notice string `json:"notice"`
}

func (p *accountsPlugin) accounts(ctx context.Context) []Account {
	host := p.Host()
	if host == nil {
		return nil
	}
	cfg, err := host.GetConfig(ctx)
	if err != nil {
		return nil
	}
	out := []Account{}
	for i := 1; i <= 4; i++ {
		label, _ := cfg[fmt.Sprintf("account%d_label", i)].(string)
		secret, _ := cfg[fmt.Sprintf("account%d_secret_id", i)].(string)
		emergency, _ := cfg[fmt.Sprintf("account%d_emergency", i)].(bool)
		label, secret = strings.TrimSpace(label), strings.TrimSpace(secret)
		if label != "" && secret != "" {
			out = append(out, Account{Label: label, SecretID: secret, Emergency: emergency})
		}
	}
	return out
}

func (p *accountsPlugin) load(ctx context.Context) {
	host := p.Host()
	if host == nil {
		return
	}
	v, found, err := host.GetState(ctx, "instance", "", stateKey)
	p.mu.Lock()
	defer p.mu.Unlock()
	p.auto = true
	if err != nil || !found {
		return
	}
	b, _ := json.Marshal(v)
	var s persisted
	if json.Unmarshal(b, &s) == nil {
		p.active, p.auto, p.notice = s.Active, s.Auto, s.Notice
	}
}

func (p *accountsPlugin) save(ctx context.Context) {
	host := p.Host()
	if host == nil {
		return
	}
	p.mu.Lock()
	s := map[string]any{"active": p.active, "auto": p.auto, "notice": p.notice}
	p.mu.Unlock()
	if err := host.SetState(ctx, "instance", "", stateKey, s); err != nil {
		log.Printf("accounts: saving state: %v", err)
	}
}

func (p *accountsPlugin) token(ctx context.Context, a Account) (string, error) {
	host := p.Host()
	if host == nil {
		return "", fmt.Errorf("host not ready")
	}
	return host.RevealSecret(ctx, a.SecretID)
}

// refresh reads usage for every account. Never logs tokens.
func (p *accountsPlugin) refresh(ctx context.Context) []Usage {
	accts := p.accounts(ctx)
	out := make([]Usage, 0, len(accts))
	for _, a := range accts {
		u := Usage{Label: a.Label, Emergency: a.Emergency}
		tok, err := p.token(ctx, a)
		if err != nil {
			u.Error = "cannot read its token"
		} else if five, week, err := fetchUsage(ctx, tok); err != nil {
			u.Error = err.Error()
		} else {
			u.Five, u.Week = five, week
		}
		out = append(out, u)
	}
	p.mu.Lock()
	for i := range out {
		out[i].Active = out[i].Label == p.active
	}
	p.usages, p.fetched = out, time.Now()
	active := p.active
	p.mu.Unlock()
	recordUsage(out, active)
	return out
}

// switchTo makes `label` the active account: writes its token for the
// launcher, and, when stopOld is set, stops agents still running on the
// account being left so Kandev restarts them on the new one.
func (p *accountsPlugin) switchTo(ctx context.Context, label, reason string, stopOld bool) (string, error) {
	var target, prev *Account
	p.mu.Lock()
	prevLabel := p.active
	p.mu.Unlock()
	for _, a := range p.accounts(ctx) {
		a := a
		if a.Label == label {
			target = &a
		}
		if a.Label == prevLabel {
			prev = &a
		}
	}
	if target == nil {
		return "", fmt.Errorf("no account named %q", label)
	}
	tok, err := p.token(ctx, *target)
	if err != nil {
		return "", fmt.Errorf("cannot read %s's token", label)
	}
	if err := writeActiveToken(tok); err != nil {
		return "", fmt.Errorf("writing the active token: %w", err)
	}
	stopped := 0
	if stopOld && prev != nil && prev.Label != label {
		if old, err := p.token(ctx, *prev); err == nil {
			stopped = stopAgentsOn(old)
		}
	}
	notice := fmt.Sprintf("Switched to %s (%s).", label, reason)
	if stopped > 0 {
		notice += fmt.Sprintf(" Restarted %d agent(s) that were on %s.", stopped, prevLabel)
	}
	p.mu.Lock()
	p.active, p.notice = label, notice
	for i := range p.usages {
		p.usages[i].Active = p.usages[i].Label == label
	}
	p.mu.Unlock()
	p.save(ctx)
	log.Printf("accounts: active=%s reason=%q stopped=%d", label, reason, stopped)
	return notice, nil
}

// maybeAutoSwitch moves off the active account when it is at its limit, moves
// off an emergency account as soon as a normal account has room, and picks a
// first active account when none is set yet.
func (p *accountsPlugin) maybeAutoSwitch(ctx context.Context, usages []Usage, why string) {
	p.mu.Lock()
	auto, active := p.auto, p.active
	p.mu.Unlock()
	if active != "" && !auto {
		return
	}
	limited := active == ""
	for _, u := range usages {
		if u.Label != active || u.Five == nil {
			continue
		}
		if u.Five.Percent >= 100 || (u.Week != nil && u.Week.Percent >= 100) {
			limited = true
		}
		if u.Emergency && normalWithRoom(usages, active) {
			limited, why = true, "a normal account has room again"
		}
	}
	if !limited {
		return
	}
	best, err := pickBest(usages, active)
	if err != nil {
		readable := 0
		for _, u := range usages {
			if u.Error == "" && u.Five != nil {
				readable++
			}
		}
		p.mu.Lock()
		if readable > 0 {
			p.notice = "Every account is at its limit."
		} else {
			p.notice = "Could not read any account's limits."
		}
		p.mu.Unlock()
		return
	}
	reason := why
	if active == "" {
		reason = "most room left"
	}
	if _, err := p.switchTo(ctx, best, reason, active != ""); err != nil {
		log.Printf("accounts: auto-switch failed: %v", err)
		return
	}
	p.appendNotice(p.resumeAll(ctx))
}

func (p *accountsPlugin) start() {
	p.mu.Lock()
	if p.started {
		p.mu.Unlock()
		return
	}
	p.started = true
	p.mu.Unlock()
	go func() {
		ctx := context.Background()
		for p.Host() == nil {
			time.Sleep(time.Second)
		}
		if path, err := installLauncher(); err != nil {
			log.Printf("accounts: installing launcher: %v", err)
		} else {
			log.Printf("accounts: launcher at %s", path)
		}
		p.load(ctx)
		for {
			usages := p.refresh(ctx)
			p.maybeAutoSwitch(ctx, usages, "the last one hit its limit")
			p.moveOffLimited(ctx, usages)
			time.Sleep(pollEvery)
		}
	}()
}

// moveOffLimited restarts agents still running on an account that is not the
// active one and is at its limit: they would fail on their next turn, and the
// restart brings them back through the launcher on the active account.
func (p *accountsPlugin) moveOffLimited(ctx context.Context, usages []Usage) {
	p.mu.Lock()
	auto, active := p.auto, p.active
	p.mu.Unlock()
	if !auto || active == "" {
		return
	}
	for _, a := range p.accounts(ctx) {
		if a.Label == active {
			continue
		}
		for _, u := range usages {
			if u.Label != a.Label || u.Five == nil || u.Five.Percent < 100 {
				continue
			}
			tok, err := p.token(ctx, a)
			if err != nil {
				continue
			}
			if n := stopAgentsOn(tok); n > 0 {
				p.mu.Lock()
				p.notice = fmt.Sprintf("%s hit its limit: restarted %d agent(s) on %s.", a.Label, n, active)
				p.mu.Unlock()
				p.appendNotice(p.resumeAll(ctx))
				log.Printf("accounts: moved %d agent(s) off %s", n, a.Label)
			}
		}
	}
}

// OnEvent re-checks usage at once when a turn fails, so the switch does not
// wait for the next poll.
func (p *accountsPlugin) OnEvent(ctx context.Context, e *pluginsdk.Event) error {
	p.start()
	b, _ := json.Marshal(e.Payload)
	s := strings.ToLower(string(b))
	if strings.Contains(s, "foreground error") || strings.Contains(s, "rate_limit") || strings.Contains(s, "hit your") {
		t := turnFromEvent(e)
		log.Printf("accounts: failed turn event %s: task=%q session=%q workspace=%q", e.EventType, t.TaskID, t.SessionID, t.WorkspaceID)
		p.pending.add(t)
		usages := p.refresh(ctx)
		p.maybeAutoSwitch(ctx, usages, "the last one hit its limit")
		p.moveOffLimited(ctx, usages)
	}
	return nil
}

func (p *accountsPlugin) appendNotice(extra string) {
	if extra == "" {
		return
	}
	p.mu.Lock()
	p.notice += extra
	p.mu.Unlock()
	p.save(context.Background())
}

func jsonResp(status int32, v any) *pluginsdk.WebhookResponse {
	b, _ := json.Marshal(v)
	return &pluginsdk.WebhookResponse{Status: status, Headers: map[string]string{"Content-Type": "application/json"}, Body: b}
}

// HandleWebhook serves the popup: status, refresh, use {"label"}, auto {"on"}.
func (p *accountsPlugin) HandleWebhook(ctx context.Context, req *pluginsdk.WebhookRequest) (*pluginsdk.WebhookResponse, error) {
	p.start()
	switch req.WebhookKey {
	case "status":
		p.mu.Lock()
		stale := time.Since(p.fetched) > pollEvery || len(p.usages) == 0
		p.mu.Unlock()
		if stale {
			p.refresh(ctx)
		}
	case "refresh":
		p.maybeAutoSwitch(ctx, p.refresh(ctx), "the last one hit its limit")
	case "use":
		var in struct{ Label string }
		if json.Unmarshal(req.Body, &in) != nil || in.Label == "" {
			return jsonResp(400, map[string]string{"error": "label required"}), nil
		}
		if _, err := p.switchTo(ctx, in.Label, "picked by hand", false); err != nil {
			return jsonResp(400, map[string]string{"error": err.Error()}), nil
		}
	case "plan":
		var plan any
		if b, err := os.ReadFile(filepath.Join(stateDir(), "plan.json")); err == nil {
			_ = json.Unmarshal(b, &plan)
		}
		p.mu.Lock()
		stale := time.Since(p.fetched) > pollEvery || len(p.usages) == 0
		p.mu.Unlock()
		if stale {
			p.refresh(ctx)
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		return jsonResp(200, map[string]any{"plan": plan, "accounts": p.usages, "active": p.active}), nil
	case "resume":
		// Manual test hook: resume one session and send it a text.
		var in struct {
			WorkspaceID, TaskID, SessionID, Text string
		}
		if json.Unmarshal(req.Body, &in) != nil || in.SessionID == "" {
			return jsonResp(400, map[string]string{"error": "workspaceid, taskid, sessionid required"}), nil
		}
		host := p.Host()
		if host == nil {
			return jsonResp(503, map[string]string{"error": "host not ready"}), nil
		}
		if err := resumeWith(ctx, host, failedTurn{WorkspaceID: in.WorkspaceID, TaskID: in.TaskID, SessionID: in.SessionID, At: time.Now()}, in.Text); err != nil {
			return jsonResp(409, map[string]string{"error": err.Error()}), nil
		}
	case "auto":
		var in struct{ On bool }
		if json.Unmarshal(req.Body, &in) != nil {
			return jsonResp(400, map[string]string{"error": "on required"}), nil
		}
		p.mu.Lock()
		p.auto = in.On
		p.mu.Unlock()
		p.save(ctx)
	default:
		return jsonResp(404, map[string]string{"error": "unknown"}), nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return jsonResp(200, map[string]any{
		"active": p.active, "auto": p.auto, "notice": p.notice,
		"accounts": p.usages, "fetched_at": p.fetched.UTC().Format(time.RFC3339),
	}), nil
}
