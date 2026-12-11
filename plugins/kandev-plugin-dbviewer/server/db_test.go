package main

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSQLiteViews(t *testing.T) {
	ctx := context.Background()
	c := Conn{Driver: "sqlite", File: filepath.Join(t.TempDir(), "t.sqlite")}
	driver, dsn, err := dsn(c, "")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open(driver, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, s := range []string{
		`create table "we""ird" (id integer primary key, name text not null default 'x', blob blob)`,
		`create index ix_name on "we""ird"(name)`,
		`insert into "we""ird" (name, blob) values ('a', x'ff00'), ('b', null)`,
	} {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
	tables, err := listTables(ctx, db, "sqlite")
	if err != nil || len(tables) != 1 || tables[0].Name != `we"ird` || tables[0].Rows != 2 {
		t.Fatalf("tables = %+v, %v", tables, err)
	}
	if _, err := findTable(ctx, db, "sqlite", "", "nope; drop table x"); err == nil {
		t.Fatal("an unknown table name reached SQL")
	}
	g, err := tableRows(ctx, db, "sqlite", tables[0], RowQuery{})
	if err != nil || g.Total != 2 || len(g.Rows) != 2 || *g.Rows[0][2] != "(2 bytes)" || g.Rows[1][2] != nil {
		t.Fatalf("rows = %+v, %v", g, err)
	}
	cols, idx, err := structure(ctx, db, "sqlite", tables[0])
	if err != nil || len(cols) != 3 || cols[1].Nullable || cols[1].Default != "'x'" || len(idx) != 1 {
		t.Fatalf("structure = %+v %+v, %v", cols, idx, err)
	}
	q, err := runSQL(ctx, db, `select count(*) as n from "we""ird"`)
	if err != nil || q.Cols[0] != "n" || *q.Rows[0][0] != "2" {
		t.Fatalf("query = %+v, %v", q, err)
	}
}

// TestLocalDB reads the owner's local app database when it is there.
func TestLocalDB(t *testing.T) {
	if os.Getenv("LOCAL_DB") == "" {
		t.Skip("set LOCAL_DB=1 to read the local app database")
	}
	ctx := context.Background()
	c := Conn{Driver: "postgres", Host: "127.0.0.1", Port: 5432, Database: "app", User: os.Getenv("USER")}
	driver, dsn, _ := dsn(c, "")
	db, err := sql.Open(driver, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tables, err := listTables(ctx, db, "postgres")
	if err != nil || len(tables) < 100 {
		t.Fatalf("tables: %d, %v", len(tables), err)
	}
	tb, err := findTable(ctx, db, "postgres", "", "issues")
	if err != nil {
		t.Fatal(err)
	}
	g, err := tableRows(ctx, db, "postgres", tb, RowQuery{Search: "welcome", Sort: "sequence_id", Desc: true})
	if err != nil || len(g.Cols) < 30 || g.Total < 1 {
		t.Fatalf("rows: %d cols, %d total, %v", len(g.Cols), g.Total, err)
	}
	cols, idx, err := structure(ctx, db, "postgres", tb)
	if err != nil || len(cols) != len(g.Cols) || len(idx) == 0 {
		t.Fatalf("structure: %d cols, %d idx, %v", len(cols), len(idx), err)
	}
	t.Logf("%d tables; issues: %d cols, %d rows, first id %s; %d indexes", len(tables), len(g.Cols), g.Total, *g.Rows[0][2], len(idx))
}

func TestAgentSQLIsReadOnly(t *testing.T) {
	ctx := context.Background()
	c := Conn{Driver: "sqlite", File: filepath.Join(t.TempDir(), "r.sqlite")}
	driver, dsn, _ := dsn(c, "")
	db, err := sql.Open(driver, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`create table t (id integer); insert into t values (1)`); err != nil {
		t.Fatal(err)
	}
	for _, row := range []struct {
		sql      string
		admitted bool // passes the tool's word check
		writes   bool // would change data
	}{
		{"select * from t", true, false},
		{"  WITH x AS (select 1) select * from x", true, false},
		{"update t set id = 2", false, true},
		{"delete from t", false, true},
		{"with d as (delete from t returning id) select * from d", true, true},
	} {
		if got := readOnlySQL.MatchString(row.sql); got != row.admitted {
			t.Errorf("%q admitted=%v, want %v", row.sql, got, row.admitted)
		}
		_, err := runReadOnly(ctx, db, "sqlite", row.sql)
		if row.writes && err == nil {
			t.Errorf("%q changed data through the read-only path", row.sql)
		}
		if !row.writes && err != nil {
			t.Errorf("%q: %v", row.sql, err)
		}
	}
	var n int
	_ = db.QueryRow("select count(*) from t").Scan(&n)
	if n != 1 {
		t.Fatalf("rows = %d, want 1: a write got through", n)
	}
	// the pooled connection is writable again for the person's own SQL
	if _, err := runSQL(ctx, db, "insert into t values (2)"); err != nil {
		t.Fatalf("own SQL after agent SQL: %v", err)
	}
}

func TestShowQueueOpensOneTabPerCall(t *testing.T) {
	q := &showQueue{byTask: map[string][]showRequest{}, recent: map[string]time.Time{}}
	r := showRequest{ID: "a", ConnID: "c", Table: "issues", SQL: "select 1", At: time.Now()}
	for _, row := range []struct {
		name, task, call string
		req              showRequest
		queued           bool
	}{
		{"first call", "t1", "inv-1", r, true},
		{"same call delivered again", "t1", "inv-1", r, false},
		{"same table and SQL, new call, seconds later", "t1", "inv-2", r, false},
		{"other SQL", "t1", "inv-3", showRequest{ID: "b", ConnID: "c", Table: "issues", SQL: "select 2", At: time.Now()}, true},
		{"other task", "t2", "inv-4", r, true},
	} {
		if got := q.push(row.task, row.call, row.req); got != row.queued {
			t.Errorf("%s: queued=%v, want %v", row.name, got, row.queued)
		}
	}
	if n := len(q.take("t1")); n != 2 {
		t.Fatalf("t1 has %d requests, want 2", n)
	}
	if n := len(q.take("t1")); n != 0 {
		t.Fatalf("taking twice returned %d, want 0", n)
	}
}

func TestRowsSearchSortAndFullValues(t *testing.T) {
	ctx := context.Background()
	c := Conn{Driver: "sqlite", File: filepath.Join(t.TempDir(), "s.sqlite")}
	driver, dsn, _ := dsn(c, "")
	db, err := sql.Open(driver, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	long := strings.Repeat("x", 5000)
	if _, err := db.Exec(`create table t (id integer, name text, note text)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`insert into t values (1, 'Alpha', ?), (2, 'beta', '50% off'), (3, 'Gamma', 'plain')`, long); err != nil {
		t.Fatal(err)
	}
	tb := Table{Name: "t", Rows: 3}
	for _, row := range []struct {
		name    string
		q       RowQuery
		firstID string
		total   int64
		wantErr bool
	}{
		{"no filter keeps insert order", RowQuery{}, "1", 3, false},
		{"search is case-insensitive", RowQuery{Search: "BETA"}, "2", 1, false},
		{"search a percent sign literally", RowQuery{Search: "50%"}, "2", 1, false},
		{"percent alone is not a wildcard", RowQuery{Search: "%"}, "2", 1, false},
		{"sort descending", RowQuery{Sort: "id", Desc: true}, "3", 3, false},
		{"sort by an unknown column is refused", RowQuery{Sort: "id; drop table t"}, "", 0, true},
	} {
		g, err := tableRows(ctx, db, "sqlite", tb, row.q)
		if row.wantErr {
			if err == nil {
				t.Errorf("%s: no error", row.name)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s: %v", row.name, err)
			continue
		}
		if g.Total != row.total || len(g.Rows) == 0 || *g.Rows[0][0] != row.firstID {
			t.Errorf("%s: total %d, first %v", row.name, g.Total, g.Rows)
		}
	}
	g, _ := tableRows(ctx, db, "sqlite", tb, RowQuery{})
	if got := *g.Rows[0][2]; got != long {
		t.Errorf("long cell cut to %d chars, want all %d", len(got), len(long))
	}
}
