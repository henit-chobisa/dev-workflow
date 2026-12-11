// Database panel: saved connections, then one database at a time: a list of its
// tables (like the Files pane), a table dropdown, Data | Structure, and SQL.
// Passwords go to Kandev's encrypted secret store through the plugin backend;
// this file never keeps them.
const PLUGIN_ID = "kandev-plugin-dbviewer";

// Tables opened as tabs, per task. getSnapshot must return the same array until it changes.
const shown = (() => {
  const KEY = "kandev-plugin-dbviewer.shown";
  let byTask = {};
  try { byTask = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { byTask = {}; }
  // Kandev drops review entries without a url; older entries were saved with an empty one.
  for (const k of Object.keys(byTask)) byTask[k] = byTask[k].map((x) => (x.url ? x : { ...x, url: "#database/" + x.reviewKey }));
  const listeners = new Map();
  const EMPTY = [];
  return {
    get: (taskId) => byTask[taskId] || EMPTY,
    add(taskId, item) {
      // Newest first: Kandev's own review tab (pr-detail) shows the first entry, so it follows
      // the latest table instead of opening beside ours.
      const list = (byTask[taskId] || []).filter((x) => x.reviewKey !== item.reviewKey);
      byTask = { ...byTask, [taskId]: [item, ...list].slice(0, 20) };
      try { localStorage.setItem(KEY, JSON.stringify(byTask)); } catch {}
      (listeners.get(taskId) || []).forEach((fn) => fn());
    },
    subscribe(taskId, fn) {
      if (!listeners.has(taskId)) listeners.set(taskId, new Set());
      listeners.get(taskId).add(fn);
      return () => listeners.get(taskId).delete(fn);
    },
  };
})();
const DEFAULT_PORT = { postgres: 5432, mysql: 3306 };

function api(host, key, body) {
  const init = body === undefined ? { method: "GET" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  return host.api.fetch("webhooks/" + key, init).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "request failed");
    return d;
  });
}

function makeDbView(host) {
  const h = host.jsx;
  const React = host.React;
  const muted = { color: "var(--muted-foreground)" };
  // macOS "Capitalize words automatically" and autocorrect reach WebKit text boxes; table names and SQL need neither.
  const plain = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false };
  const input = { height: 30, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 7, background: "var(--background)", color: "var(--foreground)", font: "inherit", fontSize: 13, boxSizing: "border-box", width: "100%" };
  const btn = (primary) => ({ height: 30, padding: "0 12px", borderRadius: 7, font: "inherit", fontSize: 13, cursor: "pointer",
    border: primary ? "1px solid var(--primary)" : "1px solid var(--border)", background: primary ? "var(--primary)" : "var(--card)", color: primary ? "var(--primary-foreground)" : "var(--foreground)" });

  function Field(label, el) {
    return h("label", { style: { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, ...muted } }, label, el);
  }

  function Form({ initial, onDone, onCancel }) {
    const [c, setC] = React.useState(initial || { driver: "postgres", name: "", host: "localhost", port: 5432, database: "", user: "" });
    const [pw, setPw] = React.useState("");
    const [err, setErr] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const set = (k) => (e) => setC({ ...c, [k]: k === "port" ? Number(e.target.value) || "" : k === "ssl" ? e.target.checked : e.target.value });
    const save = () => {
      setBusy(true); setErr("");
      api(host, "save", { conn: { ...c, port: Number(c.port) || 0 }, password: pw }).then((d) => onDone(d.items)).catch((e) => setErr(e.message)).finally(() => setBusy(false));
    };
    const sql = c.driver === "sqlite";
    return h("div", { style: { display: "flex", flexDirection: "column", gap: 12, maxWidth: 420 } },
      h("div", { style: { fontWeight: 500 } }, initial && initial.id ? "Edit connection" : "New connection"),
      h("div", { style: { display: "grid", gridTemplateColumns: "1fr 140px", gap: 10 } },
        Field("Name", h("input", { ...plain, style: input, value: c.name, onChange: set("name"), placeholder: "app" })),
        Field("Type", h("select", { style: input, value: c.driver, onChange: (e) => setC({ ...c, driver: e.target.value, port: DEFAULT_PORT[e.target.value] || "" }) },
          h("option", { value: "postgres" }, "PostgreSQL"), h("option", { value: "mysql" }, "MySQL"), h("option", { value: "sqlite" }, "SQLite")))),
      sql ? Field("SQLite file (full path)", h("input", { ...plain, style: input, value: c.file || "", onChange: set("file"), placeholder: "/Users/you/project/app.sqlite" }))
        : h(React.Fragment, null,
          h("div", { style: { display: "grid", gridTemplateColumns: "1fr 90px", gap: 10 } },
            Field("Host", h("input", { ...plain, style: input, value: c.host || "", onChange: set("host") })),
            Field("Port", h("input", { ...plain, style: input, value: c.port || "", onChange: set("port") }))),
          Field("Database", h("input", { ...plain, style: input, value: c.database || "", onChange: set("database") })),
          h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 } },
            Field("User", h("input", { ...plain, style: input, value: c.user || "", onChange: set("user") })),
            Field(initial && initial.id ? "Password (blank keeps it)" : "Password", h("input", { ...plain, style: input, type: "password", value: pw, onChange: (e) => setPw(e.target.value) }))),
          h("label", { style: { display: "flex", gap: 8, alignItems: "center", fontSize: 13 } }, h("input", { type: "checkbox", checked: !!c.ssl, onChange: set("ssl") }), "Use SSL")),
      err ? h("div", { style: { fontSize: 12, color: "var(--destructive)" } }, err) : null,
      h("div", { style: { display: "flex", gap: 8 } },
        h("button", { type: "button", style: btn(true), disabled: busy, onClick: save }, busy ? "Saving…" : "Save"),
        h("button", { type: "button", style: btn(false), onClick: onCancel }, "Cancel")));
  }


  const fmt = (n) => (n < 0 ? "" : Number(n).toLocaleString("en-US"));
  const keyOf = (t) => (t.schema ? t.schema + "." : "") + t.name;
  const bar = { height: 40, flexShrink: 0, display: "flex", alignItems: "center", gap: 8, padding: "0 12px", borderBottom: "1px solid var(--border)" };
  const link = { border: "none", background: "none", color: "var(--muted-foreground)", padding: 0, cursor: "pointer", font: "inherit" };
  const small = (on) => ({ height: 26, padding: "0 10px", borderRadius: 6, cursor: "pointer", font: "inherit", fontSize: 13,
    border: on ? "1px solid var(--primary)" : "1px solid var(--border)", background: on ? "var(--primary)" : "var(--card)", color: on ? "var(--primary-foreground)" : "var(--foreground)" });
  // Striped tables (the owner's pick, style B): tinted header with a firm line, no row lines,
  // every other row tinted so the eye keeps its line across wide rows.
  const th = { position: "sticky", top: 0, background: "var(--muted)", textAlign: "left", fontWeight: 500, padding: "9px 14px", borderBottom: "1px solid color-mix(in srgb, var(--foreground) 14%, transparent)", whiteSpace: "nowrap", zIndex: 1 };
  const td = { padding: "8px 14px", whiteSpace: "nowrap", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis" };
  const stripe = (i) => ({ background: i % 2 ? "color-mix(in srgb, var(--foreground) 3.5%, transparent)" : "transparent" });
  const SHOWN = 300;

  function csv(grid) {
    const esc = (v) => (v === null ? "" : /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    return [grid.cols.map(esc).join(","), ...grid.rows.map((r) => r.map(esc).join(","))].join("\n");
  }
  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function pretty(v) {
    const t = v.trim();
    if (!(t.startsWith("{") || t.startsWith("["))) return v;
    try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return v; }
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } finally { ta.remove(); }
    return Promise.resolve();
  }

  // The rows: click a header to sort (ascending, descending, none), drag its right edge to
  // resize, click a cell to see and copy its whole value. Cmd/Ctrl+C copies the chosen cell.
  function GridView({ grid, sort, desc, onSort }) {
    const [widths, setWidths] = React.useState({});
    const [cell, setCell] = React.useState(null); // { r, c }
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => { setCell(null); }, [grid]);
    const value = cell && grid.rows[cell.r] ? grid.rows[cell.r][cell.c] : undefined;
    const copy = () => { if (value === undefined) return; copyText(value === null ? "NULL" : value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); };
    const startResize = (col, e) => {
      e.preventDefault(); e.stopPropagation();
      const thEl = e.currentTarget.closest("th");
      const x0 = e.clientX, w0 = thEl.getBoundingClientRect().width;
      const move = (ev) => setWidths((w) => ({ ...w, [col]: Math.max(60, Math.round(w0 + ev.clientX - x0)) }));
      const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
      window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
    };
    const widthStyle = (col) => (widths[col] ? { width: widths[col], minWidth: widths[col], maxWidth: widths[col] } : {});
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "c" && value !== undefined && !String(window.getSelection() || "")) { e.preventDefault(); copy(); }
      if (e.key === "Escape") setCell(null);
    };
    return h("div", { style: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } },
      h("div", { tabIndex: 0, onKeyDown, style: { flex: 1, minHeight: 0, overflow: "auto", outline: "none" } },
        h("table", { style: { borderCollapse: "collapse", fontSize: 13, minWidth: "100%" } },
          h("thead", null, h("tr", null, grid.cols.map((c, i) => h("th", { key: i, style: { ...th, ...widthStyle(c), padding: 0 } },
            // A positioned box inside the sticky header cell: it anchors the resize handle at the column's edge.
            h("div", { style: { position: "relative", padding: "9px 18px 9px 14px" } },
            h("button", { type: "button", onClick: onSort ? () => onSort(c) : undefined, title: onSort ? "Sort by " + c : c,
              style: { border: "none", background: "none", padding: 0, font: "inherit", fontWeight: 500, color: "inherit", cursor: onSort ? "pointer" : "default", display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", ...(widths[c] ? { maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" } : {}) } },
              c, sort === c ? h("span", { "aria-label": desc ? "sorted descending" : "sorted ascending", style: { fontSize: 10, color: "var(--muted-foreground)" } }, desc ? "▼" : "▲") : null),
            h("span", { role: "separator", "aria-label": "Resize " + c, onMouseDown: (e) => startResize(c, e),
              style: { position: "absolute", top: 0, right: 0, bottom: 0, width: 6, cursor: "col-resize" } })))))),
          h("tbody", null, grid.rows.map((r, i) => h("tr", { key: i, className: "kdb-tr", style: stripe(i) }, r.map((v, j) => {
            const on = cell && cell.r === i && cell.c === j;
            const base = { ...td, ...widthStyle(grid.cols[j]), cursor: "pointer", boxShadow: on ? "inset 0 0 0 2px var(--primary)" : "none" };
            return v === null
              ? h("td", { key: j, onClick: () => setCell({ r: i, c: j }), style: { ...base, color: "var(--muted-foreground)" } }, "NULL")
              : h("td", { key: j, onClick: () => setCell({ r: i, c: j }), style: base }, v);
          }))))),
        grid.cols.length === 0 ? h("p", { style: { margin: "16px 12px", color: "var(--muted-foreground)" } }, "Done.") : null),
      value !== undefined ? h("div", { style: { flexShrink: 0, maxHeight: "45%", minHeight: 120, display: "flex", flexDirection: "column", borderTop: "1px solid var(--border)", background: "var(--card)" } },
        h("div", { style: { display: "flex", alignItems: "center", gap: 10, padding: "6px 12px", borderBottom: "1px solid var(--border)", fontSize: 12 } },
          h("span", { style: { fontWeight: 500 } }, grid.cols[cell.c]),
          h("span", { style: muted }, "row " + (cell.r + 1) + (value ? " · " + value.length.toLocaleString("en-US") + " characters" : "")),
          h("div", { style: { flex: 1 } }),
          h("button", { type: "button", onClick: copy, style: small(false) }, copied ? "Copied" : "Copy"),
          h("button", { type: "button", "aria-label": "Close the cell view", onClick: () => setCell(null), style: { ...link, fontSize: 14 } }, "×")),
        h("pre", { style: { margin: 0, padding: "10px 12px", overflow: "auto", flex: 1, font: "12px/1.5 Menlo, monospace", whiteSpace: "pre-wrap", wordBreak: "break-word", userSelect: "text" } },
          value === null ? "NULL" : pretty(value))) : null);
  }

  function StructureView({ s }) {
    return h("div", { style: { flex: 1, minHeight: 0, overflow: "auto" } },
      h("table", { style: { borderCollapse: "collapse", fontSize: 13, width: "100%" } },
        h("thead", null, h("tr", null, ["Column", "Type", "Null", "Default"].map((c) => h("th", { key: c, style: th }, c)))),
        h("tbody", null, s.columns.map((c, i) => h("tr", { key: c.name, className: "kdb-tr", style: stripe(i) },
          h("td", { style: td }, c.name),
          h("td", { style: { ...td, color: "var(--muted-foreground)" } }, c.type),
          h("td", { style: { ...td, color: "var(--muted-foreground)" } }, c.nullable ? "yes" : "no"),
          h("td", { style: { ...td, color: "var(--muted-foreground)" }, title: c.default }, c.default))))),
      h("div", { style: { padding: "14px 12px 4px", fontWeight: 500, fontSize: 13 } }, "Indexes"),
      s.indexes.length === 0 ? h("div", { style: { padding: "0 12px 14px", ...muted, fontSize: 12 } }, "None")
        : h("div", { style: { display: "flex", flexDirection: "column", gap: 6, padding: "0 12px 14px", fontSize: 12 } },
          s.indexes.map((ix) => h("div", { key: ix.name },
            h("div", null, ix.name),
            h("div", { style: { ...muted, font: "11px/1.5 Menlo, monospace", whiteSpace: "pre-wrap", wordBreak: "break-word" } }, ix.def)))));
  }

  function Browser({ conn, onBack, initial }) {
    const [tables, setTables] = React.useState(null);
    const [filter, setFilter] = React.useState("");
    const [table, setTable] = React.useState(null);
    const [view, setView] = React.useState("data");
    const [offset, setOffset] = React.useState(0);
    const [sort, setSort] = React.useState({ col: "", desc: false });
    const [search, setSearch] = React.useState("");
    const [searchQ, setSearchQ] = React.useState(""); // what was last sent, 300 ms after typing stops
    React.useEffect(() => { const t = setTimeout(() => { setSearchQ(search); setOffset(0); }, 300); return () => clearTimeout(t); }, [search]);
    const cycleSort = (col) => { setOffset(0); setSort((s) => (s.col !== col ? { col, desc: false } : !s.desc ? { col, desc: true } : { col: "", desc: false })); };
    const [grid, setGrid] = React.useState(null);
    const [struct, setStruct] = React.useState(null);
    const [sqlOpen, setSqlOpen] = React.useState(false);
    const [sqlText, setSqlText] = React.useState("");
    const [sqlGrid, setSqlGrid] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [err, setErr] = React.useState("");
    const call = (key, body) => api(host, key, { id: conn.id, ...body });

    React.useEffect(() => { call("tables").then((d) => setTables(d.tables)).catch((e) => setErr(e.message)); }, []);
    React.useEffect(() => {
      if (!initial || !tables || table) return;
      const t = tables.find((x) => (x.schema || "") === (initial.schema || "") && x.name === initial.name);
      if (t) openTable(t); else setErr("No table " + initial.name);
    }, [tables]);
    const ranInitial = React.useRef(false);
    React.useEffect(() => {
      if (!table || !initial || !initial.sql || ranInitial.current) return;
      ranInitial.current = true;
      setSqlText(initial.sql); setSqlOpen(true); setBusy(true);
      call("readquery", { sql: initial.sql }).then(setSqlGrid).catch((e) => setErr(e.message)).finally(() => setBusy(false));
    }, [table]);
    React.useEffect(() => {
      if (!table || sqlOpen) return;
      setErr(""); setBusy(true);
      const body = { schema: table.schema || "", table: table.name, offset, sort: sort.col, desc: sort.desc, search: searchQ };
      (view === "data" ? call("rows", body).then(setGrid) : call("structure", body).then(setStruct))
        .catch((e) => setErr(e.message)).finally(() => setBusy(false));
    }, [table && keyOf(table), view, offset, sqlOpen, sort.col, sort.desc, searchQ]);

    const openTable = (t) => { setTable(t); setOffset(0); setGrid(null); setStruct(null); setSqlOpen(false); setView("data"); setSort({ col: "", desc: false }); setSearch(""); setSearchQ(""); };
    const toggleSql = () => {
      if (!sqlText) setSqlText(table ? "select * from " + (table.schema ? table.schema + "." : "") + table.name + " limit 100;" : "select 1;");
      setSqlOpen(!sqlOpen); setErr("");
    };
    const run = () => {
      setErr(""); setBusy(true);
      call("query", { sql: sqlText }).then(setSqlGrid).catch((e) => setErr(e.message)).finally(() => setBusy(false));
    };
    const errLine = err ? h("div", { style: { padding: "8px 12px", fontSize: 12, color: "var(--destructive-foreground, #b81511)", borderBottom: "1px solid var(--border)", whiteSpace: "pre-wrap" } }, err) : null;
    const sqlBox = sqlOpen ? h("div", { style: { padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, borderBottom: "1px solid var(--border)" } },
      h("textarea", { ...plain, "aria-label": "SQL", value: sqlText, onChange: (e) => setSqlText(e.target.value), spellCheck: false,
        onKeyDown: (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); run(); } },
        style: { height: 80, resize: "vertical", boxSizing: "border-box", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 7, background: "var(--card)", color: "var(--foreground)", font: "12px/1.5 Menlo, monospace" } }),
      h("div", { style: { display: "flex", gap: 8, alignItems: "center" } },
        h("button", { type: "button", onClick: run, disabled: busy, style: { ...small(true), height: 28, padding: "0 14px" } }, busy ? "Running…" : "Run"),
        h("span", { style: { ...muted, fontSize: 12 } }, "⌘ Enter"))) : null;
    const wrap = { display: "flex", flexDirection: "column", height: "100%", background: "var(--background)", color: "var(--foreground)", fontSize: 13 };

    if (!table && !sqlOpen) {
      const all = tables || [];
      const q = filter.trim().toLowerCase();
      const hits = q ? all.filter((t) => keyOf(t).toLowerCase().includes(q)) : all;
      return h("div", { style: wrap },
        h("div", { style: bar },
          h("button", { type: "button", onClick: onBack, style: link }, "← Connections"),
          h("span", { style: { fontWeight: 500 } }, conn.name),
          h("div", { style: { flex: 1 } }),
          h("button", { type: "button", onClick: toggleSql, style: small(false) }, "SQL")),
        errLine,
        h("div", { style: { padding: "10px 12px 6px" } },
          h("input", { ...plain, "aria-label": "Find a table", value: filter, onChange: (e) => setFilter(e.target.value), placeholder: tables ? "Search " + fmt(all.length) + " tables" : "Loading tables…",
            style: { width: "100%", boxSizing: "border-box", height: 30, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 7, background: "var(--card)", color: "var(--foreground)", font: "inherit" } })),
        h("div", { style: { flex: 1, minHeight: 0, overflow: "auto", padding: "2px 6px 8px", display: "flex", flexDirection: "column" } },
          hits.slice(0, SHOWN).map((t) => h("button", { key: keyOf(t), type: "button", onClick: () => openTable(t), className: "kdb-row",
            style: { flexShrink: 0, display: "flex", alignItems: "center", gap: 10, height: 30, padding: "0 8px", border: "none", borderRadius: 6, background: "none", color: "inherit", cursor: "pointer", textAlign: "left", font: "inherit" } },
            h("svg", { "aria-hidden": "true", width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, style: { color: "var(--muted-foreground)", flexShrink: 0 } },
              h("rect", { x: 1.5, y: 2.5, width: 13, height: 11, rx: 1.5 }), h("path", { d: "M1.5 6.5h13M6 6.5v7" })),
            h("span", { style: { flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, keyOf(t)),
            h("span", { style: { ...muted, fontSize: 12 } }, fmt(t.rows)))),
          hits.length > SHOWN ? h("div", { style: { padding: "8px", ...muted, fontSize: 12 } }, fmt(hits.length - SHOWN) + " more. Type to narrow the list.") : null,
          tables && hits.length === 0 ? h("div", { style: { padding: "8px", ...muted } }, "No table matches.") : null));
    }

    const seg = (on) => ({ height: 24, padding: "0 10px", border: "none", borderRadius: 5, cursor: "pointer", font: "inherit", fontSize: 13, color: "var(--foreground)",
      background: on ? "var(--card)" : "transparent", boxShadow: on ? "0 1px 2px rgba(0,0,0,0.08)" : "none" });
    let shown = sqlOpen ? sqlGrid : grid;
    if (sqlOpen && sqlGrid && (sort.col || search.trim())) {
      const ci = sqlGrid.cols.indexOf(sort.col), q = search.trim().toLowerCase();
      let rows = q ? sqlGrid.rows.filter((r) => r.some((v) => v !== null && v.toLowerCase().includes(q))) : sqlGrid.rows;
      if (ci >= 0) {
        const num = (v) => (v !== null && v.trim() !== "" && !isNaN(Number(v)) ? Number(v) : null);
        rows = [...rows].sort((a, b) => {
          const x = a[ci], y = b[ci];
          if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
          const nx = num(x), ny = num(y);
          const c = nx !== null && ny !== null ? nx - ny : x.localeCompare(y);
          return sort.desc ? -c : c;
        });
      }
      shown = { ...sqlGrid, rows };
    }
    const searchBar = (sqlOpen ? sqlGrid : view === "data") ? h("div", { style: { padding: "6px 12px", borderBottom: "1px solid var(--border)" } },
      h("input", { autoCapitalize: "off", autoCorrect: "off", spellCheck: false, "aria-label": "Search rows", value: search, onChange: (e) => setSearch(e.target.value),
        placeholder: sqlOpen ? "Search these results" : "Search every column",
        style: { width: "100%", boxSizing: "border-box", height: 28, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--card)", color: "var(--foreground)", font: "inherit", fontSize: 12 } })) : null;
    let footer = "";
    if (sqlOpen && sqlGrid) footer = (shown.rows.length !== sqlGrid.rows.length ? fmt(shown.rows.length) + " of " : "") + fmt(sqlGrid.rows.length) + (sqlGrid.rows.length >= 500 ? " rows (first 500)" : " rows") + " · " + sqlGrid.ms + " ms";
    else if (!sqlOpen && grid) footer = grid.rows.length ? fmt(grid.offset + 1) + "–" + fmt(grid.offset + grid.rows.length) + " of " + fmt(grid.total) + " rows" : "No rows";
    const canNext = !sqlOpen && grid && grid.offset + grid.rows.length < grid.total;
    return h("div", { style: wrap },
      h("div", { style: bar },
        h("button", { type: "button", onClick: () => { setTable(null); setSqlOpen(false); setErr(""); }, "aria-label": "Back to tables", style: { ...link, padding: "0 2px" } }, "←"),
        table ? h("select", { "aria-label": "Table", value: keyOf(table), onChange: (e) => openTable((tables || []).find((t) => keyOf(t) === e.target.value)),
          style: { height: 28, maxWidth: 240, minWidth: 0, padding: "0 6px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--card)", color: "var(--foreground)", font: "inherit" } },
          (tables || []).map((t) => h("option", { key: keyOf(t), value: keyOf(t) }, keyOf(t))))
          : h("span", { style: { fontWeight: 500 } }, conn.name),
        h("div", { style: { flex: 1 } }),
        table && !initial && document.querySelector(".dv-dockview") ? h("button", { type: "button", title: "Open this table in its own tab", onClick: () => openAsTab(conn, table), style: small(false) }, "Open as tab") : null,
        h("button", { type: "button", onClick: toggleSql, style: small(sqlOpen) }, "SQL"),
        table ? h("div", { role: "tablist", "aria-label": "View", style: { display: "flex", padding: 2, gap: 2, background: "var(--muted)", borderRadius: 7 } },
          h("button", { type: "button", role: "tab", "aria-selected": !sqlOpen && view === "data", onClick: () => { setSqlOpen(false); setView("data"); }, style: seg(!sqlOpen && view === "data") }, "Data"),
          h("button", { type: "button", role: "tab", "aria-selected": !sqlOpen && view === "structure", onClick: () => { setSqlOpen(false); setView("structure"); }, style: seg(!sqlOpen && view === "structure") }, "Structure")) : null),
      sqlBox, errLine,
      !sqlOpen && view === "structure"
        ? (struct ? h(StructureView, { s: struct }) : h("div", { style: { padding: 12, ...muted } }, "Loading…"))
        : (shown ? h(React.Fragment, null, searchBar, h(GridView, { grid: shown, sort: sort.col, desc: sort.desc, onSort: cycleSort })) : h("div", { style: { flex: 1, padding: 12, ...muted } }, sqlOpen ? "Run a query to see its rows." : "Loading…")),
      (!sqlOpen && view === "structure") || !shown ? null : h("div", { style: { height: 32, flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "0 12px", borderTop: "1px solid var(--border)", ...muted, fontSize: 12 } },
        h("span", null, footer, busy ? " · loading…" : ""),
        h("div", { style: { flex: 1 } }),
        !sqlOpen ? h("button", { type: "button", "aria-label": "Previous page", disabled: !grid || grid.offset === 0, onClick: () => setOffset(Math.max(0, offset - 100)), style: { ...link, opacity: grid && grid.offset > 0 ? 1 : 0.4 } }, "‹ Prev") : null,
        !sqlOpen ? h("button", { type: "button", "aria-label": "Next page", disabled: !canNext, onClick: () => setOffset(offset + 100), style: { ...link, opacity: canNext ? 1 : 0.4 } }, "Next ›") : null,
        h("button", { type: "button", onClick: () => download((sqlOpen ? "query" : table.name) + ".csv", csv(shown)), style: link }, "Export")));
  }

  // A table as its own tab: Kandev's review panel is the one tab a plugin both draws and can open.
  // Kandev draws a review tab only when the provider lists that review for the task, so the
  // tables opened as tabs are kept per task (local storage, so tabs survive a reload).
  function openAsTab(conn, t, sql, reqId) {
    const taskId = host.store.getState().tasks && host.store.getState().tasks.activeTaskId;
    const number = sql ? t.name + "?" + (reqId || Date.now()) : t.name;
    const reviewKey = conn.id + "/" + (t.schema ? t.schema + "." : "") + number;
    const title = sql ? t.name + " · query" : t.name;
    // List first (newest first), then ask to open a moment later: by then Kandev's own review tab
    // shows this table, and opening just switches to it. Without that tab, ours opens instead.
    if (taskId) shown.add(taskId, { providerId: "dbview", reviewKey, title, url: "#database/" + reviewKey, sql: sql || "",
      connectionScope: conn.id, repositoryId: t.schema || "-", changeRequestNumber: number, state: "open" });
    setTimeout(() => host.openTaskReview({ providerId: "dbview", reviewKey, connectionScope: conn.id,
      repositoryId: t.schema || "-", changeRequestNumber: number, title, presentation: "desktop" }), 250);
  }
  function TableTab(props) {
    const [conn, setConn] = React.useState(null);
    const [err, setErr] = React.useState("");
    React.useEffect(() => {
      api(host, "connections").then((d) => {
        const c = (d.items || []).find((x) => x.id === props.connectionScope);
        c ? setConn(c) : setErr("That database connection was removed.");
      }).catch((e) => setErr(e.message));
    }, [props.connectionScope]);
    if (err) return h("div", { style: { padding: 16, ...muted } }, err);
    if (!conn) return h("div", { style: { padding: 16, ...muted } }, "Loading…");
    const entry = shown.get(props.taskId).find((x) => x.reviewKey === props.reviewKey);
    const initial = { schema: props.repositoryId === "-" ? "" : props.repositoryId, name: String(props.changeRequestNumber).split("?")[0], sql: entry && entry.sql };
    return h(Browser, { conn, initial, onBack: () => {} });
  }
  makeDbView.TableTab = TableTab;
  makeDbView.openAsTab = openAsTab;

  return function DatabaseView() {
    const [items, setItems] = React.useState(null);
    const [view, setView] = React.useState({ mode: "list" });
    const [err, setErr] = React.useState("");
    React.useEffect(() => { api(host, "connections").then((d) => setItems(d.items || [])).catch((e) => setErr(e.message)); }, []);

    const open = (c) => { setErr(""); setView({ mode: "open", conn: c }); };
    const remove = (c) => api(host, "delete", { id: c.id }).then((d) => setItems(d.items)).catch((e) => setErr(e.message));

    if (view.mode === "open") return h(Browser, { conn: view.conn, onBack: () => setView({ mode: "list" }) });

    const page = { padding: "24px 24px", display: "flex", flexDirection: "column", gap: 16, fontSize: 13, color: "var(--foreground)", height: "100%", boxSizing: "border-box", overflow: "auto" };
    if (view.mode === "form") {
      return h("div", { style: page }, h(Form, { initial: view.conn, onCancel: () => setView({ mode: "list" }), onDone: (list) => { setItems(list); setView({ mode: "list" }); } }));
    }
    const describe = (c) => c.driver === "sqlite" ? "SQLite · " + (c.file || "").split("/").slice(-1)[0] : `${c.driver === "postgres" ? "PostgreSQL" : "MySQL"} · ${c.host}:${c.port}${c.database ? " · " + c.database : ""}`;
    return h("div", { style: page },
      h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
        h("span", { style: { fontWeight: 500, fontSize: 14 } }, "Connections"),
        h("button", { type: "button", style: btn(false), onClick: () => setView({ mode: "form" }) }, "+ Add")),
      err ? h("div", { style: { fontSize: 12, color: "var(--destructive)" } }, err) : null,
      items === null ? h("div", { style: muted }, "Loading…")
        : items.length === 0 ? h("div", { style: muted }, "No connections yet. Add one to browse tables and run SQL.")
        : h("div", { style: { display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" } },
          items.map((c, i) => h("div", { key: c.id, style: { display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderTop: i ? "1px solid var(--border)" : "none", background: "var(--card)" } },
            h("button", { type: "button", onClick: () => open(c), style: { flex: 1, textAlign: "left", border: "none", background: "none", cursor: "pointer", font: "inherit", color: "inherit", padding: 0, display: "flex", flexDirection: "column", gap: 2 } },
              h("span", { style: { fontWeight: 500 } }, c.name), h("span", { style: { fontSize: 12, ...muted } }, describe(c))),
            h("button", { type: "button", onClick: () => setView({ mode: "form", conn: c }), style: { ...btn(false), height: 26, fontSize: 12 } }, "Edit"),
            h("button", { type: "button", onClick: () => remove(c), style: { ...btn(false), height: 26, fontSize: 12, color: "var(--muted-foreground)" } }, "Remove")))));
  };
}

// One watcher however many message boxes are mounted: every 2 s while the window is
// visible, collect the open task's show_table requests and open each as a tab.
let watchers = 0, watchTimer = null;
const opened = new Set();
function startWatching(host, open) {
  watchers += 1;
  if (watchTimer) return;
  watchTimer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    const tasks = host.store.getState().tasks;
    const task = tasks && tasks.activeTaskId;
    if (!task) return;
    api(host, "pending", { task }).then((d) => (d.items || []).forEach((r) => {
      if (opened.has(r.id)) return; // a request reaches the screen once
      opened.add(r.id);
      open({ id: r.conn_id }, { schema: r.schema || "", name: r.table }, r.sql, r.id);
    })).catch(() => {});
  }, 2000);
}
function stopWatching() {
  watchers -= 1;
  if (watchers <= 0 && watchTimer) { clearInterval(watchTimer); watchTimer = null; watchers = 0; }
}

window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry, host) {
    if (!document.getElementById("kdb-style")) {
      const st = document.createElement("style");
      st.id = "kdb-style";
      st.textContent = ".kdb-row:hover{background:var(--muted) !important}.kdb-tr:hover{background:color-mix(in srgb,var(--foreground) 7%,transparent) !important}";
      document.head.appendChild(st);
    }
    const View = makeDbView(host);
    registry.registerComponent("chat-input-actions", function ShowWatcher() {
      host.React.useEffect(() => { startWatching(host, makeDbView.openAsTab); return stopWatching; }, []);
      return null;
    });
    registry.registerReviewProvider({
      id: "dbview", label: "Database", changeRequestNoun: "table", order: 99,
      getSnapshot: (taskId) => shown.get(taskId), subscribe: (taskId, fn) => shown.subscribe(taskId, fn), refresh: async () => {},
      ReviewPanel: makeDbView.TableTab,
    });
    registry.registerTaskPanel({ id: "database", title: "Database", Component: View });
    registry.registerNavItem({ id: "database", label: "Database", path: "/database", icon: "book", section: "main" });
    registry.registerRoute("/database", () => host.jsx("div", { style: { height: "calc(100vh - 48px)" } }, host.jsx(View)), { topbar: { subtitle: "Saved connections" } });
  },
  destroy() { if (watchTimer) clearInterval(watchTimer); watchTimer = null; watchers = 0; },
});
