// Command kandev-plugin-dbviewer: a minimal database viewer for Kandev.
// It keeps a list of saved connections (passwords in Kandev's encrypted
// secret store) and reads each database itself: the table list, a table's
// rows and structure, and SQL the person types. No other process runs.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"log"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/kdlbs/kandev/pluginsdk"
)

const stateKey = "connections"

// Conn is a saved connection. The password is never stored here.
type Conn struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Driver   string `json:"driver"` // postgres | mysql | sqlite
	Host     string `json:"host,omitempty"`
	Port     int    `json:"port,omitempty"`
	Database string `json:"database,omitempty"`
	User     string `json:"user,omitempty"`
	SSL      bool   `json:"ssl,omitempty"`
	File     string `json:"file,omitempty"`
}

type dbPlugin struct {
	pluginsdk.UnimplementedPlugin
	mu    sync.Mutex
	dbs   map[string]*sql.DB
	shows *showQueue
}

var (
	_ pluginsdk.Plugin          = (*dbPlugin)(nil)
	_ pluginsdk.AgentToolPlugin = (*dbPlugin)(nil)
)

func (p *dbPlugin) load(ctx context.Context) []Conn {
	v, found, err := p.Host().GetState(ctx, "instance", "", stateKey)
	if err != nil || !found {
		return []Conn{}
	}
	var out struct{ Items []Conn }
	b, _ := json.Marshal(v)
	_ = json.Unmarshal(b, &out)
	if out.Items == nil {
		out.Items = []Conn{}
	}
	return out.Items
}

func (p *dbPlugin) store(ctx context.Context, items []Conn) error {
	var m map[string]any
	b, _ := json.Marshal(map[string]any{"items": items})
	_ = json.Unmarshal(b, &m)
	return p.Host().SetState(ctx, "instance", "", stateKey, m)
}

func secretKey(id string) string { return "conn." + id + ".password" }

// open returns the pooled handle for one connection, opening it on first use.
func (p *dbPlugin) open(ctx context.Context, c Conn) (*sql.DB, error) {
	p.mu.Lock()
	db := p.dbs[c.ID]
	p.mu.Unlock()
	if db != nil {
		return db, nil
	}
	pw := ""
	if c.Driver != "sqlite" {
		pw, _, _ = p.Host().GetSecret(ctx, secretKey(c.ID))
	}
	driver, dsn, err := dsn(c, pw)
	if err != nil {
		return nil, err
	}
	db, err = sql.Open(driver, dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(3)
	db.SetConnMaxIdleTime(5 * time.Minute) // idle connections close on their own
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, err
	}
	p.mu.Lock()
	if old := p.dbs[c.ID]; old != nil {
		db.Close()
		db = old
	} else {
		p.dbs[c.ID] = db
	}
	p.mu.Unlock()
	return db, nil
}

func (p *dbPlugin) forget(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if db := p.dbs[id]; db != nil {
		db.Close()
	}
	delete(p.dbs, id)
}

func (p *dbPlugin) closeAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, db := range p.dbs {
		db.Close()
		delete(p.dbs, id)
	}
}

func reply(status int32, v any) *pluginsdk.WebhookResponse {
	b, _ := json.Marshal(v)
	return &pluginsdk.WebhookResponse{Status: status, Headers: map[string]string{"Content-Type": "application/json"}, Body: b}
}

func fail(status int32, msg string) *pluginsdk.WebhookResponse {
	return reply(status, map[string]string{"error": msg})
}

func newID() string { b := make([]byte, 6); _, _ = rand.Read(b); return hex.EncodeToString(b) }

type request struct {
	Conn     Conn   `json:"conn"`
	Password string `json:"password"`
	ID       string `json:"id"`
	Schema   string `json:"schema"`
	Table    string `json:"table"`
	Offset   int    `json:"offset"`
	SQL      string `json:"sql"`
	Task     string `json:"task"`
	Sort     string `json:"sort"`
	Desc     bool   `json:"desc"`
	Search   string `json:"search"`
}

func (p *dbPlugin) HandleWebhook(ctx context.Context, req *pluginsdk.WebhookRequest) (*pluginsdk.WebhookResponse, error) {
	if p.Host() == nil {
		return fail(503, "starting"), nil
	}
	var in request
	if len(req.Body) > 0 {
		if err := json.Unmarshal(req.Body, &in); err != nil {
			return fail(400, "could not read the request: "+err.Error()), nil
		}
	}
	items := p.load(ctx)
	switch req.WebhookKey {
	case "connections":
		return reply(200, map[string]any{"items": items}), nil
	case "save":
		return p.save(ctx, items, in), nil
	case "pending":
		// The task screen collects what agents asked to show (see show.go).
		return reply(200, map[string]any{"items": p.shows.take(in.Task)}), nil
	case "delete":
		out := []Conn{}
		for _, c := range items {
			if c.ID != in.ID {
				out = append(out, c)
			}
		}
		p.forget(in.ID)
		_ = p.Host().DeleteSecret(ctx, secretKey(in.ID))
		if err := p.store(ctx, out); err != nil {
			return fail(500, "could not save"), nil
		}
		return reply(200, map[string]any{"items": out}), nil
	}

	var conn *Conn
	for i := range items {
		if items[i].ID == in.ID {
			conn = &items[i]
		}
	}
	if conn == nil {
		return fail(404, "no such connection"), nil
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	db, err := p.open(ctx, *conn)
	if err != nil {
		return fail(409, "could not connect: "+err.Error()), nil
	}
	switch req.WebhookKey {
	case "tables":
		t, err := listTables(ctx, db, conn.Driver)
		if err != nil {
			return fail(409, err.Error()), nil
		}
		return reply(200, map[string]any{"tables": t}), nil
	case "rows", "structure":
		t, err := findTable(ctx, db, conn.Driver, in.Schema, in.Table)
		if err != nil {
			return fail(404, err.Error()), nil
		}
		if req.WebhookKey == "rows" {
			g, err := tableRows(ctx, db, conn.Driver, t, RowQuery{Offset: max(0, in.Offset), Sort: in.Sort, Desc: in.Desc, Search: in.Search})
			if err != nil {
				return fail(409, err.Error()), nil
			}
			return reply(200, g), nil
		}
		cols, idx, err := structure(ctx, db, conn.Driver, t)
		if err != nil {
			return fail(409, err.Error()), nil
		}
		return reply(200, map[string]any{"columns": cols, "indexes": idx}), nil
	case "readquery": // SQL an agent asked to show: read-only at the database
		g, err := runReadOnly(ctx, db, conn.Driver, in.SQL)
		if err != nil {
			return fail(409, err.Error()), nil
		}
		return reply(200, g), nil
	case "query":
		g, err := runSQL(ctx, db, in.SQL)
		if err != nil {
			return fail(409, err.Error()), nil
		}
		return reply(200, g), nil
	}
	return fail(404, "unknown"), nil
}

func (p *dbPlugin) save(ctx context.Context, items []Conn, in request) *pluginsdk.WebhookResponse {
	if in.Conn.Name == "" || in.Conn.Driver == "" {
		return fail(400, "name and type are required")
	}
	if in.Conn.Driver == "sqlite" && in.Conn.File == "" {
		return fail(400, "a SQLite file path is required")
	}
	if in.Conn.ID == "" {
		in.Conn.ID = newID()
		items = append(items, in.Conn)
	} else {
		for i := range items {
			if items[i].ID == in.Conn.ID {
				items[i] = in.Conn
			}
		}
		p.forget(in.Conn.ID)
	}
	if in.Password != "" {
		if err := p.Host().SetSecret(ctx, secretKey(in.Conn.ID), in.Password); err != nil {
			return fail(500, "could not store the password")
		}
	}
	if err := p.store(ctx, items); err != nil {
		return fail(500, "could not save")
	}
	return reply(200, map[string]any{"items": items})
}

func main() {
	p := &dbPlugin{dbs: map[string]*sql.DB{}, shows: &showQueue{byTask: map[string][]showRequest{}, recent: map[string]time.Time{}}}
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	go func() { <-sig; p.closeAll(); os.Exit(0) }()
	log.Printf("dbviewer: ready")
	pluginsdk.Serve(p)
}
