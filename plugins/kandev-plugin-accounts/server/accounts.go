package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Account is one Claude login the operator configured: a label and the id of a
// Kandev global secret that holds its OAuth token (from `claude setup-token`).
type Account struct {
	Label     string `json:"label"`
	SecretID  string `json:"-"`
	Emergency bool   `json:"emergency"`
}

// Window is one usage window as Claude's usage endpoint reports it.
type Window struct {
	Percent  float64 `json:"percent"`
	ResetsAt string  `json:"resets_at"`
}

// Usage is what the popup shows for one account.
type Usage struct {
	Label  string  `json:"label"`
	Five   *Window `json:"five_hour,omitempty"`
	Week   *Window `json:"seven_day,omitempty"`
	Error  string  `json:"error,omitempty"`
	Active bool    `json:"active"`
	// Emergency accounts are used only when every other account is at its limit.
	Emergency bool `json:"emergency,omitempty"`
}

const messagesURL = "https://api.anthropic.com/v1/messages"

// fetchUsage reads an account's limits the way Claude Code does: from the
// anthropic-ratelimit-unified-* headers on a model reply. Kandev's stored
// tokens come from `claude setup-token` and carry only the user:inference
// scope, so the /api/oauth/usage endpoint refuses them (403); a one-token
// Haiku request is allowed and returns the same numbers. A 429 still carries
// the headers, so a limited account reads as 100%.
func fetchUsage(ctx context.Context, token string) (five, week *Window, err error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	body := `{"model":"claude-haiku-5-5","max_tokens":1,"system":"You are Claude Code, Anthropic's official CLI for Claude.","messages":[{"role":"user","content":"hi"}]}`
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, messagesURL, strings.NewReader(body))
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("anthropic-beta", "oauth-2025-04-20")
	req.Header.Set("content-type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, nil, fmt.Errorf("limit check failed: %w", err)
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
	five = headerWindow(resp.Header, "5h")
	week = headerWindow(resp.Header, "7d")
	if five == nil && week == nil {
		return nil, nil, fmt.Errorf("limit check answered %d with no limit headers", resp.StatusCode)
	}
	return five, week, nil
}

// headerWindow reads anthropic-ratelimit-unified-<w>-utilization (a fraction,
// or a percent), -reset (unix seconds or RFC 3339) and -status (rejected = at
// the limit).
func headerWindow(h http.Header, w string) *Window {
	pre := "anthropic-ratelimit-unified-" + w + "-"
	util, reset, status := h.Get(pre+"utilization"), h.Get(pre+"reset"), h.Get(pre+"status")
	if util == "" && status == "" {
		return nil
	}
	out := &Window{}
	if v, err := strconv.ParseFloat(util, 64); err == nil {
		if v <= 1 {
			v *= 100
		}
		out.Percent = v
	}
	if status == "rejected" {
		out.Percent = 100
	}
	if secs, err := strconv.ParseInt(reset, 10, 64); err == nil {
		out.ResetsAt = time.Unix(secs, 0).UTC().Format(time.RFC3339)
	} else if reset != "" {
		out.ResetsAt = reset
	}
	return out
}

// stateDir holds the launcher and the active account's token (0600), outside
// any repository.
func stateDir() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".kandev", "accounts")
}

const launcherScript = `#!/bin/sh
# Installed by kandev-plugin-accounts. Set as an agent profile's command prefix:
# it starts the agent with the Claude account the accounts popup marks active,
# and falls back to the profile's own token when none is set.
f="$HOME/.kandev/accounts/active.token"
if [ -r "$f" ]; then
  CLAUDE_CODE_OAUTH_TOKEN="$(cat "$f")"
  export CLAUDE_CODE_OAUTH_TOKEN
fi
[ "$1" = "--" ] && shift
exec "$@"
`

// installLauncher writes the launcher script (idempotent) and returns its path.
func installLauncher() (string, error) {
	dir := stateDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	p := filepath.Join(dir, "with-account")
	if cur, err := os.ReadFile(p); err == nil && string(cur) == launcherScript {
		return p, nil
	}
	return p, os.WriteFile(p, []byte(launcherScript), 0o700)
}

// writeActiveToken atomically replaces the token the launcher reads.
func writeActiveToken(token string) error {
	dir := stateDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".active-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if _, err := tmp.WriteString(token); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(dir, "active.token"))
}

func fingerprint(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:8])
}

// agentProcs lists running Claude ACP agents with the fingerprint of the token
// each one started with (read from its environment; same-user processes only).
func agentProcs() map[int]string {
	out, err := exec.Command("/bin/ps", "-axo", "pid=,command=").Output()
	if err != nil {
		return nil
	}
	procs := map[int]string{}
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if !strings.Contains(line, "claude-agent-acp") || strings.Contains(line, "npm exec") {
			continue
		}
		pidStr, _, _ := strings.Cut(line, " ")
		pid, err := strconv.Atoi(pidStr)
		if err != nil {
			continue
		}
		env, err := exec.Command("/bin/ps", "-E", "-ww", "-o", "command=", "-p", pidStr).Output()
		if err != nil {
			continue
		}
		fp := ""
		for _, f := range strings.Fields(string(env)) {
			if v, ok := strings.CutPrefix(f, "CLAUDE_CODE_OAUTH_TOKEN="); ok {
				fp = fingerprint(v)
			}
		}
		procs[pid] = fp
	}
	return procs
}

// stopAgentsOn stops agents that started with the given token, so Kandev
// starts them again through the launcher with the active account. Returns how
// many it stopped. Agents on other accounts are left alone.
func stopAgentsOn(token string) int {
	want := fingerprint(token)
	n := 0
	for pid, fp := range agentProcs() {
		if fp == want {
			if syscall.Kill(pid, syscall.SIGTERM) == nil {
				n++
			}
		}
	}
	return n
}

// pickBest returns the label with the most 5-hour room, skipping `except`,
// accounts at their limit and accounts whose usage could not be read. An
// emergency account is picked only when no other account has room.
func pickBest(usages []Usage, except string) (string, error) {
	normal, emergency := []Usage{}, []Usage{}
	for _, u := range usages {
		if u.Label == except || !hasRoom(u) {
			continue
		}
		if u.Emergency {
			emergency = append(emergency, u)
		} else {
			normal = append(normal, u)
		}
	}
	cands := normal
	if len(cands) == 0 {
		cands = emergency
	}
	if len(cands) == 0 {
		return "", errors.New("every other account is at its limit or unreadable")
	}
	sort.Slice(cands, func(i, j int) bool { return cands[i].Five.Percent < cands[j].Five.Percent })
	return cands[0].Label, nil
}

// hasRoom reports whether an account's limits were read and neither window is full.
func hasRoom(u Usage) bool {
	if u.Error != "" || u.Five == nil || u.Five.Percent >= 100 {
		return false
	}
	return u.Week == nil || u.Week.Percent < 100
}

// normalWithRoom returns a non-emergency account with room, other than except.
func normalWithRoom(usages []Usage, except string) bool {
	for _, u := range usages {
		if u.Label != except && !u.Emergency && hasRoom(u) {
			return true
		}
	}
	return false
}

// recordUsage writes the latest snapshot (usage.json) and appends one line per
// account to usage-history.jsonl, for the day planner. Percentages and reset
// times only: never tokens.
func recordUsage(usages []Usage, active string) {
	dir := stateDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return
	}
	now := time.Now().UTC().Format(time.RFC3339)
	snap := map[string]any{"at": now, "active": active, "accounts": usages}
	if b, err := json.MarshalIndent(snap, "", "  "); err == nil {
		_ = os.WriteFile(filepath.Join(dir, "usage.json"), b, 0o600)
	}
	f, err := os.OpenFile(filepath.Join(dir, "usage-history.jsonl"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	for _, u := range usages {
		if u.Error != "" {
			continue
		}
		line := map[string]any{"at": now, "label": u.Label, "active": u.Label == active}
		if u.Five != nil {
			line["five"], line["five_reset"] = u.Five.Percent, u.Five.ResetsAt
		}
		if u.Week != nil {
			line["week"], line["week_reset"] = u.Week.Percent, u.Week.ResetsAt
		}
		if b, err := json.Marshal(line); err == nil {
			_, _ = f.Write(append(b, '\n'))
		}
	}
}
