// Command kandev-plugin-keep-awake keeps the Mac from sleeping while Kandev runs.
//
// When on (the default) it runs `caffeinate -i -s -w <this pid>`: no idle sleep,
// and no system sleep on power. caffeinate exits by itself when this process
// does, so quitting Kandev lets the Mac sleep again. The choice lives in one
// file, so it survives restarts without a state grant.
package main

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"syscall"

	"github.com/kdlbs/kandev/pluginsdk"
)

type awakePlugin struct {
	pluginsdk.UnimplementedPlugin
	mu   sync.Mutex
	cmd  *exec.Cmd
	file string // exists = the person turned it off
}

var _ pluginsdk.Plugin = (*awakePlugin)(nil)

type status struct {
	On        bool   `json:"on"`
	Running   bool   `json:"running"`
	Supported bool   `json:"supported"`
	Error     string `json:"error,omitempty"`
}

func (p *awakePlugin) wantOn() bool {
	_, err := os.Stat(p.file)
	return os.IsNotExist(err)
}

// apply starts or stops caffeinate to match the saved choice. Holds p.mu.
func (p *awakePlugin) apply() error {
	on := p.wantOn()
	if !on && p.cmd != nil {
		_ = p.cmd.Process.Kill()
		_ = p.cmd.Wait()
		p.cmd = nil
	}
	if on && p.cmd == nil && runtime.GOOS == "darwin" {
		cmd := exec.Command("/usr/bin/caffeinate", "-i", "-s", "-w", strconv.Itoa(os.Getpid()))
		if err := cmd.Start(); err != nil {
			return err
		}
		p.cmd = cmd
		go func(c *exec.Cmd) { // notice if it exits on its own
			_ = c.Wait()
			p.mu.Lock()
			if p.cmd == c {
				p.cmd = nil
			}
			p.mu.Unlock()
		}(cmd)
	}
	return nil
}

func (p *awakePlugin) status(err error) status {
	s := status{On: p.wantOn(), Running: p.cmd != nil, Supported: runtime.GOOS == "darwin"}
	if err != nil {
		s.Error = err.Error()
	}
	return s
}

func reply(code int32, v any) *pluginsdk.WebhookResponse {
	b, _ := json.Marshal(v)
	return &pluginsdk.WebhookResponse{Status: code, Headers: map[string]string{"Content-Type": "application/json"}, Body: b}
}

func (p *awakePlugin) HandleWebhook(_ context.Context, req *pluginsdk.WebhookRequest) (*pluginsdk.WebhookResponse, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	switch req.WebhookKey {
	case "status":
		return reply(200, p.status(p.apply())), nil
	case "set":
		var in struct {
			On bool `json:"on"`
		}
		if err := json.Unmarshal(req.Body, &in); err != nil {
			return reply(400, map[string]string{"error": "could not read the request"}), nil
		}
		var err error
		if in.On {
			if err = os.Remove(p.file); os.IsNotExist(err) {
				err = nil
			}
		} else {
			err = os.WriteFile(p.file, []byte("off\n"), 0o600)
		}
		if err == nil {
			err = p.apply()
		}
		return reply(200, p.status(err)), nil
	}
	return reply(404, map[string]string{"error": "unknown webhook"}), nil
}

func main() {
	home, _ := os.UserHomeDir()
	dir := filepath.Join(home, ".kandev", "keep-awake")
	_ = os.MkdirAll(dir, 0o700)
	p := &awakePlugin{file: filepath.Join(dir, "off")}
	p.mu.Lock()
	if err := p.apply(); err != nil {
		log.Printf("keep-awake: could not start caffeinate: %v", err)
	}
	p.mu.Unlock()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		<-sig
		p.mu.Lock()
		if p.cmd != nil {
			_ = p.cmd.Process.Kill()
		}
		os.Exit(0)
	}()
	log.Printf("keep-awake: ready")
	pluginsdk.Serve(p)
}
