package main

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"
	_ "github.com/jackc/pgx/v5/stdlib"
	_ "modernc.org/sqlite"
)

const (
	pageSize   = 100
	maxSQLRows = 500
	maxCell    = 1 << 20 // whole values reach the screen (copy, the cell view); only huge blobs are cut
)

// Table is one entry of the table list.
type Table struct {
	Schema string `json:"schema,omitempty"`
	Name   string `json:"name"`
	Rows   int64  `json:"rows"` // -1 when unknown
}

// Grid is what the Data view and the SQL view draw.
type Grid struct {
	Cols   []string    `json:"cols"`
	Rows   [][]*string `json:"rows"` // nil cell = NULL
	Total  int64       `json:"total"`
	Offset int         `json:"offset"`
	Ms     int64       `json:"ms"`
}

// Column and Index are what the Structure view draws.
type Column struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	Nullable bool   `json:"nullable"`
	Default  string `json:"default"`
}

type Index struct {
	Name string `json:"name"`
	Def  string `json:"def"`
}

func dsn(c Conn, password string) (string, string, error) {
	switch c.Driver {
	case "postgres":
		u := url.URL{Scheme: "postgres", Host: c.Host + ":" + strconv.Itoa(c.Port), Path: "/" + c.Database}
		if password != "" {
			u.User = url.UserPassword(c.User, password)
		} else if c.User != "" {
			u.User = url.User(c.User)
		}
		q := url.Values{}
		if c.SSL {
			q.Set("sslmode", "require")
		} else {
			q.Set("sslmode", "disable")
		}
		u.RawQuery = q.Encode()
		return "pgx", u.String(), nil
	case "mysql":
		cfg := mysql.NewConfig()
		cfg.User, cfg.Passwd, cfg.Net = c.User, password, "tcp"
		cfg.Addr = c.Host + ":" + strconv.Itoa(c.Port)
		cfg.DBName = c.Database
		if c.SSL {
			cfg.TLSConfig = "true"
		}
		return "mysql", cfg.FormatDSN(), nil
	case "sqlite":
		return "sqlite", "file:" + c.File + "?_pragma=busy_timeout(3000)", nil
	}
	return "", "", fmt.Errorf("unknown database type %q", c.Driver)
}

func quote(driver, s string) string {
	if driver == "mysql" {
		return "`" + strings.ReplaceAll(s, "`", "``") + "`"
	}
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

func qualified(driver string, t Table) string {
	if t.Schema == "" {
		return quote(driver, t.Name)
	}
	return quote(driver, t.Schema) + "." + quote(driver, t.Name)
}

func listTables(ctx context.Context, db *sql.DB, driver string) ([]Table, error) {
	var q string
	switch driver {
	case "postgres":
		q = `select n.nspname, c.relname, case when c.reltuples >= 0 then c.reltuples::bigint else coalesce(s.n_live_tup, -1) end
		     from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_stat_user_tables s on s.relid = c.oid
		     where c.relkind in ('r','p') and not c.relispartition and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%'
		     order by (n.nspname <> 'public'), n.nspname, c.relname`
	case "mysql":
		q = `select '', table_name, coalesce(table_rows, -1) from information_schema.tables
		     where table_schema = database() and table_type = 'BASE TABLE' order by table_name`
	case "sqlite":
		q = `select '', name, -1 from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`
	}
	rows, err := db.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Table{}
	for rows.Next() {
		var t Table
		if err := rows.Scan(&t.Schema, &t.Name, &t.Rows); err != nil {
			return nil, err
		}
		if driver == "postgres" && t.Schema == "public" {
			t.Schema = ""
		}
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if driver == "sqlite" { // small files: exact counts are cheap
		for i := range out {
			_ = db.QueryRowContext(ctx, "select count(*) from "+quote(driver, out[i].Name)).Scan(&out[i].Rows)
		}
	}
	return out, nil
}

// findTable keeps every table name that reaches SQL one the database itself listed.
func findTable(ctx context.Context, db *sql.DB, driver, schema, name string) (Table, error) {
	tables, err := listTables(ctx, db, driver)
	if err != nil {
		return Table{}, err
	}
	for _, t := range tables {
		if t.Name == name && t.Schema == schema {
			return t, nil
		}
	}
	return Table{}, fmt.Errorf("no table %q", name)
}

func cell(v any) *string {
	var s string
	switch x := v.(type) {
	case nil:
		return nil
	case []byte:
		if utf8.Valid(x) {
			s = string(x)
		} else {
			s = fmt.Sprintf("(%d bytes)", len(x))
		}
	case time.Time:
		s = x.Format("2006-01-02 15:04:05")
	case [16]byte: // uuid from pgx
		s = fmt.Sprintf("%x-%x-%x-%x-%x", x[0:4], x[4:6], x[6:8], x[8:10], x[10:16])
	default:
		s = fmt.Sprint(x)
	}
	if len(s) > maxCell {
		s = s[:maxCell] + "…"
	}
	return &s
}

func readGrid(rows *sql.Rows, limit int) (Grid, error) {
	cols, err := rows.Columns()
	if err != nil {
		return Grid{}, err
	}
	g := Grid{Cols: cols, Rows: [][]*string{}}
	for rows.Next() && len(g.Rows) < limit {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return Grid{}, err
		}
		r := make([]*string, len(cols))
		for i, v := range vals {
			r[i] = cell(v)
		}
		g.Rows = append(g.Rows, r)
	}
	return g, rows.Err()
}

// RowQuery is one page of a table: where it starts, its sort, and a search over every column.
type RowQuery struct {
	Offset int
	Sort   string // a column name; checked against the table's own columns
	Desc   bool
	Search string
}

func columnsOf(ctx context.Context, db *sql.DB, driver string, t Table) ([]string, error) {
	rows, err := db.QueryContext(ctx, "select * from "+qualified(driver, t)+" limit 0")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return rows.Columns()
}

// searchWhere matches the text in any column, case-insensitively where the database allows.
func searchWhere(driver string, cols []string, text string) (string, []any) {
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
	pattern := "%" + esc + "%"
	parts := make([]string, 0, len(cols))
	args := []any{}
	for _, c := range cols {
		switch driver {
		case "postgres":
			parts = append(parts, "cast("+quote(driver, c)+" as text) ilike $1 escape '\\'")
		case "mysql":
			parts = append(parts, "cast("+quote(driver, c)+" as char) like ? escape '\\\\'")
			args = append(args, pattern)
		default:
			parts = append(parts, "cast("+quote(driver, c)+" as text) like ? escape '\\'")
			args = append(args, pattern)
		}
	}
	if driver == "postgres" {
		args = []any{pattern}
	}
	return " where (" + strings.Join(parts, " or ") + ")", args
}

func tableRows(ctx context.Context, db *sql.DB, driver string, t Table, q RowQuery) (Grid, error) {
	start := time.Now()
	cols, err := columnsOf(ctx, db, driver, t)
	if err != nil {
		return Grid{}, err
	}
	where, args := "", []any{}
	if strings.TrimSpace(q.Search) != "" {
		where, args = searchWhere(driver, cols, strings.TrimSpace(q.Search))
	}
	order := ""
	if q.Sort != "" {
		if !slices.Contains(cols, q.Sort) {
			return Grid{}, fmt.Errorf("no column %q", q.Sort)
		}
		order = " order by " + quote(driver, q.Sort)
		if q.Desc {
			order += " desc"
		}
	}
	text := fmt.Sprintf("select * from %s%s%s limit %d offset %d", qualified(driver, t), where, order, pageSize, q.Offset)
	rows, err := db.QueryContext(ctx, text, args...)
	if err != nil {
		return Grid{}, err
	}
	defer rows.Close()
	g, err := readGrid(rows, pageSize)
	if err != nil {
		return Grid{}, err
	}
	g.Offset, g.Total = q.Offset, t.Rows
	if where != "" || t.Rows < 1_000_000 { // exact when cheap or filtered; the estimate otherwise
		_ = db.QueryRowContext(ctx, "select count(*) from "+qualified(driver, t)+where, args...).Scan(&g.Total)
	}
	g.Ms = time.Since(start).Milliseconds()
	return g, nil
}

func structure(ctx context.Context, db *sql.DB, driver string, t Table) ([]Column, []Index, error) {
	cols, idx := []Column{}, []Index{}
	switch driver {
	case "sqlite":
		rows, err := db.QueryContext(ctx, "select name, type, \"notnull\", coalesce(dflt_value, '') from pragma_table_info(?)", t.Name)
		if err != nil {
			return nil, nil, err
		}
		for rows.Next() {
			var c Column
			var notnull int
			if err := rows.Scan(&c.Name, &c.Type, &notnull, &c.Default); err != nil {
				rows.Close()
				return nil, nil, err
			}
			c.Nullable = notnull == 0
			cols = append(cols, c)
		}
		rows.Close()
		ir, err := db.QueryContext(ctx, "select name, coalesce(sql, '') from sqlite_master where type = 'index' and tbl_name = ? order by name", t.Name)
		if err != nil {
			return nil, nil, err
		}
		defer ir.Close()
		for ir.Next() {
			var i Index
			if err := ir.Scan(&i.Name, &i.Def); err != nil {
				return nil, nil, err
			}
			idx = append(idx, i)
		}
		return cols, idx, ir.Err()
	case "postgres", "mysql":
		schema := t.Schema
		colQ := `select column_name, data_type, is_nullable = 'YES', coalesce(column_default, '') from information_schema.columns
		         where table_schema = $1 and table_name = $2 order by ordinal_position`
		idxQ := `select indexname, indexdef from pg_indexes where schemaname = $1 and tablename = $2 order by indexname`
		if driver == "postgres" && schema == "" {
			schema = "public"
		}
		if driver == "mysql" {
			colQ = `select column_name, column_type, is_nullable = 'YES', coalesce(column_default, '') from information_schema.columns
			        where table_schema = database() and ? = '' and table_name = ? order by ordinal_position`
			idxQ = `select index_name, concat(if(non_unique = 0, 'unique ', ''), '(', group_concat(column_name order by seq_in_index), ')')
			        from information_schema.statistics where table_schema = database() and ? = '' and table_name = ? group by index_name, non_unique order by index_name`
		}
		rows, err := db.QueryContext(ctx, colQ, schema, t.Name)
		if err != nil {
			return nil, nil, err
		}
		for rows.Next() {
			var c Column
			if err := rows.Scan(&c.Name, &c.Type, &c.Nullable, &c.Default); err != nil {
				rows.Close()
				return nil, nil, err
			}
			cols = append(cols, c)
		}
		rows.Close()
		ir, err := db.QueryContext(ctx, idxQ, schema, t.Name)
		if err != nil {
			return nil, nil, err
		}
		defer ir.Close()
		for ir.Next() {
			var i Index
			if err := ir.Scan(&i.Name, &i.Def); err != nil {
				return nil, nil, err
			}
			idx = append(idx, i)
		}
		return cols, idx, ir.Err()
	}
	return cols, idx, nil
}

// runSQL runs what the person typed in the SQL box, on their own database.
func runSQL(ctx context.Context, db *sql.DB, text string) (Grid, error) {
	start := time.Now()
	rows, err := db.QueryContext(ctx, text)
	if err != nil {
		return Grid{}, err
	}
	defer rows.Close()
	g, err := readGrid(rows, maxSQLRows)
	if err != nil {
		return Grid{}, err
	}
	g.Total = int64(len(g.Rows))
	g.Ms = time.Since(start).Milliseconds()
	return g, nil
}

// runReadOnly runs SQL an agent supplied: the database itself refuses any write,
// so a statement that only looks like a read (a data-changing CTE) still cannot change data.
func runReadOnly(ctx context.Context, db *sql.DB, driver, text string) (Grid, error) {
	if driver == "sqlite" {
		c, err := db.Conn(ctx)
		if err != nil {
			return Grid{}, err
		}
		defer c.Close()
		if _, err := c.ExecContext(ctx, "pragma query_only = on"); err != nil {
			return Grid{}, err
		}
		defer c.ExecContext(context.Background(), "pragma query_only = off") //nolint:errcheck
		start := time.Now()
		rows, err := c.QueryContext(ctx, text)
		if err != nil {
			return Grid{}, err
		}
		defer rows.Close()
		g, err := readGrid(rows, maxSQLRows)
		g.Total, g.Ms = int64(len(g.Rows)), time.Since(start).Milliseconds()
		return g, err
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Grid{}, err
	}
	defer tx.Rollback() //nolint:errcheck
	start := time.Now()
	rows, err := tx.QueryContext(ctx, text)
	if err != nil {
		return Grid{}, err
	}
	defer rows.Close()
	g, err := readGrid(rows, maxSQLRows)
	g.Total, g.Ms = int64(len(g.Rows)), time.Since(start).Milliseconds()
	return g, err
}
