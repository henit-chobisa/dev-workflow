// Documents panel: the task's Plan and the markdown files of its card folder in
// one list. A document can start with a legend comment and mark lines with {tag};
// the panel colours those lines and filters by them. Light mode only.
const PLUGIN_ID = "kandev-plugin-documents";

const COLORS = {
  green: { bg: "#e4f3e8", ink: "#1e6b3a", dot: "#2e8b4e" },
  amber: { bg: "#fcefd4", ink: "#7a5000", dot: "#c98a12" },
  red: { bg: "#fbe3e0", ink: "#a1281d", dot: "#c9473a" },
  blue: { bg: "#e4ecfb", ink: "#1f4fa8", dot: "#2f5fd0" },
  grey: { bg: "#efefec", ink: "#55554f", dot: "#8a8a84" },
};

// ---- pure helpers (tested through definition.internals) ----

// The legend is an HTML comment on the first lines:
//   <!-- legend
//   yay: green | You answered
//   read-by: Spec, Build
//   -->
function parseLegend(text) {
  const m = /^\s*<!--\s*legend[ \t]*\r?\n([\s\S]*?)-->[ \t]*\r?\n?/.exec(text);
  if (!m) return { legend: [], readBy: [], body: text };
  const legend = [];
  let readBy = [];
  for (const raw of m[1].split(/\r?\n/)) {
    const line = raw.trim();
    const i = line.indexOf(":");
    if (!line || i < 1) continue;
    const key = line.slice(0, i).trim();
    const rest = line.slice(i + 1).trim();
    if (key === "read-by") {
      readBy = rest.split(",").map((s) => s.trim()).filter(Boolean);
      continue;
    }
    const bar = rest.indexOf("|");
    const color = (bar < 0 ? rest : rest.slice(0, bar)).trim().toLowerCase();
    const label = bar < 0 ? key : rest.slice(bar + 1).trim() || key;
    legend.push({ tag: key, color: COLORS[color] ? color : "grey", label });
  }
  return { legend, readBy, body: text.slice(m[0].length) };
}

const MARK_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)?\{([^{}\s]+)\}[ \t]*/;

// Splits markdown into blocks, one per line for headings, list items and marked
// lines. Consecutive plain lines join into one paragraph.
function parseBlocks(body, legend) {
  const known = new Map(legend.map((l) => [l.tag, l]));
  const blocks = [];
  const lines = body.split(/\r?\n/);
  let para = null;
  const flush = () => { para = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      blocks.push({ k: "code", text: code.join("\n") });
      flush();
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const mark = MARK_RE.exec(line);
    if (mark && known.has(mark[2])) {
      const l = known.get(mark[2]);
      blocks.push({ k: "m", tag: l.tag, color: l.color, label: l.label, text: line.slice(mark[0].length) });
      flush();
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { blocks.push({ k: "h", level: h[1].length, text: h[2] }); flush(); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push({ k: "hr" }); flush(); continue; }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
        if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      }
      i--;
      blocks.push({ k: "table", rows });
      flush();
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) { blocks.push({ k: "li", depth: Math.floor(li[1].length / 2), bullet: /\d/.test(li[2]) ? li[2] : "•", text: li[3] }); para = blocks[blocks.length - 1]; continue; }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) { blocks.push({ k: "quote", text: q[1] }); flush(); continue; }
    if (para) para.text += " " + line.trim();
    else { para = { k: "p", text: line.trim() }; blocks.push(para); }
  }
  return blocks;
}

const estimateTokens = (text) => Math.ceil(text.length / 4);
function formatTokens(n) {
  return n >= 1000 ? "~" + (n / 1000).toFixed(1).replace(/\.0$/, "") + "K tokens" : "~" + n + " tokens";
}

function titleFromName(name) {
  const base = name.replace(/\.md$/, "").replace(/[-_]+/g, " ").trim();
  return base ? base[0].toUpperCase() + base.slice(1) : name;
}

// One document from raw text.
function buildDoc({ id, title, by, text }) {
  const { legend, readBy, body } = parseLegend(text);
  const blocks = parseBlocks(body, legend);
  const counts = legend.map((l) => ({ ...l, n: blocks.filter((b) => b.k === "m" && b.tag === l.tag).length }));
  return { id, title, by, readBy, legend: counts, blocks, tokens: formatTokens(estimateTokens(text)) };
}

// ---- data ----

function api(host, path) {
  return host.api.fetch(path, { method: "GET" }).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "request failed");
    return d;
  });
}

// The Plan panel reads the plan over Kandev's websocket ("task.plan.get").
function readPlan(host, taskId) {
  return new Promise((resolve) => {
    let ws;
    const done = (v) => { clearTimeout(timer); try { ws && ws.close(); } catch {} resolve(v); };
    const timer = setTimeout(() => done(null), 6000);
    try {
      const base = host.api.baseUrl || window.location.origin;
      ws = new WebSocket(base.replace(/^http/, "ws").replace(/\/$/, "") + "/ws");
    } catch { done(null); return; }
    ws.onopen = () => ws.send(JSON.stringify({ id: "documents-plan", type: "request", action: "task.plan.get", payload: { task_id: taskId } }));
    ws.onerror = () => done(null);
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.id === "documents-plan") done(m.type === "response" && m.payload && typeof m.payload.content === "string" ? m.payload : null);
    };
  });
}

// Kandev task documents. The route is not mounted on every install; any failure means none.
async function readTaskDocuments(host, taskId) {
  try {
    const r = await fetch((host.api.baseUrl || "") + "/api/v1/office/tasks/" + encodeURIComponent(taskId) + "/documents");
    if (!r.ok) return [];
    const list = ((await r.json()).documents || []);
    return await Promise.all(list.map(async (d) => {
      if (typeof d.content === "string") return d;
      const one = await fetch((host.api.baseUrl || "") + "/api/v1/office/tasks/" + encodeURIComponent(taskId) + "/documents/" + encodeURIComponent(d.key));
      return one.ok ? (await one.json()).document : d;
    }));
  } catch { return []; }
}

async function loadDocs(host, taskId) {
  const [plan, tdocs, folder] = await Promise.all([
    readPlan(host, taskId),
    readTaskDocuments(host, taskId),
    api(host, "webhooks/docs?task=" + encodeURIComponent(taskId)).catch((e) => ({ error: e.message })),
  ]);
  const docs = [];
  if (plan) docs.push(buildDoc({ id: "plan", title: "Plan", by: plan.created_by || "Kandev Plan", text: plan.content }));
  for (const d of tdocs) {
    if (typeof d.content === "string") docs.push(buildDoc({ id: "task:" + d.key, title: d.title || titleFromName(d.key), by: d.author_name || "Kandev task document", text: d.content }));
  }
  for (const f of folder.files || []) {
    docs.push(buildDoc({ id: "file:" + f.name, title: titleFromName(f.name), by: f.name + ", card folder", text: f.content }));
  }
  return { docs, error: folder.error || "" };
}

// ---- view ----

// The list width and whether the list is shown are kept in localStorage.
const LIST_MIN = 140, LIST_MAX = 520;
const clampListWidth = (w) => Math.max(LIST_MIN, Math.min(LIST_MAX, Math.round(w)));
function readPref(key, fallback) {
  try {
    const v = JSON.parse(window.localStorage.getItem(PLUGIN_ID + ":" + key));
    if (key === "listWidth") return typeof v === "number" ? clampListWidth(v) : fallback;
    return typeof v === typeof fallback ? v : fallback;
  } catch { return fallback; }
}
function writePref(key, v) {
  try { window.localStorage.setItem(PLUGIN_ID + ":" + key, JSON.stringify(v)); } catch {}
}

function makeView(host) {
  const h = host.jsx;
  const React = host.React;
  const font = "Geist, Figtree, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const mono = "'Geist Mono', ui-monospace, monospace";
  // Calm greys: body text is soft grey, only bold and headings go dark.
  const body = "#62625c";
  const muted = "#8b8b85";
  const strong = "#1d1d1b";
  const head = "#3a3a36";

  // `code`, **bold**, *italic* and [text](https://link), nothing else.
  function inline(text) {
    const out = [];
    const re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
    let last = 0, m, n = 0;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const key = n++;
      if (m[1] !== undefined) out.push(h("code", { key, style: { fontFamily: mono, fontSize: 12, background: "#f1f1ed", color: "#55554f", padding: "1px 4px", borderRadius: 4 } }, m[1]));
      else if (m[2] !== undefined) out.push(h("strong", { key, style: { color: strong, fontWeight: 600 } }, m[2]));
      else if (m[3] !== undefined) out.push(h("em", { key }, m[3]));
      else out.push(h("a", { key, href: m[5], target: "_blank", rel: "noreferrer", style: { color: "#3f63b8" } }, m[4]));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  function Block({ b, dim }) {
    const opacity = dim ? 0.3 : 1;
    const text = { fontSize: 13.5, lineHeight: 1.55, color: body, opacity, margin: 0 };
    if (b.k === "m") {
      const c = COLORS[b.color];
      return h("div", { "data-mark": b.tag, style: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "2px 12px", padding: "5px 10px", borderRadius: 6, background: c.bg, opacity } },
        h("span", { style: { flex: "1 1 280px", minWidth: 0, fontSize: 13.5, lineHeight: 1.55, color: body, overflowWrap: "anywhere" } }, inline(b.text)),
        h("span", { style: { fontSize: 11.5, fontWeight: 500, color: c.ink, whiteSpace: "nowrap", paddingTop: 2 } }, b.label));
    }
    if (b.k === "h") return h("div", { role: "heading", "aria-level": b.level, style: { margin: b.level === 1 ? "6px 0 2px" : "12px 0 0", fontSize: b.level === 1 ? 15.5 : 13.5, fontWeight: 600, color: head, opacity } }, inline(b.text));
    if (b.k === "li") return h("div", { style: { ...text, display: "flex", gap: 8, paddingLeft: b.depth * 16 } }, h("span", { style: { color: muted } }, b.bullet), h("span", { style: { minWidth: 0, overflowWrap: "anywhere" } }, inline(b.text)));
    if (b.k === "code") return h("pre", { style: { margin: 0, padding: "8px 12px", borderRadius: 6, background: "#f1f1ed", color: "#55554f", fontFamily: mono, fontSize: 12, overflowX: "auto", opacity } }, b.text);
    if (b.k === "hr") return h("hr", { style: { width: "100%", border: 0, borderTop: "1px solid #e8e8e3", opacity } });
    if (b.k === "quote") return h("div", { style: { ...text, borderLeft: "2px solid #dcdcd6", paddingLeft: 12, color: muted } }, inline(b.text));
    if (b.k === "table") {
      return h("div", { style: { overflowX: "auto", opacity } }, h("table", { style: { borderCollapse: "collapse", fontSize: 13, color: body } }, h("tbody", null,
        b.rows.map((r, i) => h("tr", { key: i }, r.map((c, j) => h(i === 0 ? "th" : "td", { key: j, style: { border: "1px solid #e8e8e3", padding: "4px 8px", textAlign: "left", fontWeight: i === 0 ? 600 : 400, color: i === 0 ? head : body } }, inline(c)))))))); 
    }
    return h("p", { style: text }, inline(b.text));
  }

  function chip(active, color) {
    return { fontSize: 12.5, minHeight: 28, padding: "2px 10px", borderRadius: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: font,
      color: active ? "#ffffff" : body, border: "1px solid " + (active ? "#3a3a36" : "#e2e2dd"), background: active ? "#3a3a36" : "#ffffff" };
  }

  function Item({ d, active, onPick }) {
    return h("button", { type: "button", onClick: onPick, "data-doc": d.id, title: d.title, style: { textAlign: "left", border: 0, background: active ? "#ececf6" : "transparent", borderRadius: 6, padding: "0 8px", cursor: "pointer", display: "flex", alignItems: "center", gap: 8, minHeight: 32, color: active ? head : body, fontFamily: font, fontSize: 13.5, fontWeight: active ? 600 : 400, width: "100%" } },
      h("span", { style: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, d.title),
      d.legend.slice(0, 3).map((l) => h("span", { key: l.tag, style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11.5, color: muted } }, h("span", { style: { width: 6, height: 6, borderRadius: 3, background: COLORS[l.color].dot } }), l.n)),
      h("span", { style: { fontSize: 11.5, color: muted } }, d.tokens));
  }

  function Viewer({ d, listOpen, onToggleList }) {
    const [only, setOnly] = React.useState(null);
    React.useEffect(() => setOnly(null), [d.id]);
    return h("div", { style: { flex: "1 1 0", minWidth: 0, overflow: "auto", background: "#fdfdfb", display: "flex", flexDirection: "column" } },
      h("div", { style: { position: "sticky", top: 0, zIndex: 1, background: "#fdfdfb", padding: "12px 24px 10px", borderBottom: "1px solid #ecece7", display: "flex", flexDirection: "column", gap: 8 } },
        h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
          h("button", { type: "button", "data-testid": "toggle-list", onClick: onToggleList, title: listOpen ? "Hide the list" : "Show the list", "aria-label": listOpen ? "Hide the list" : "Show the list",
            style: { border: "1px solid #e2e2dd", background: "#ffffff", color: muted, borderRadius: 6, width: 26, height: 26, padding: 0, cursor: "pointer", fontFamily: font, fontSize: 13.5, lineHeight: 1 } }, listOpen ? "‹" : "›"),
          h("h1", { style: { margin: 0, fontSize: 15.5, fontWeight: 600, color: head } }, d.title)),
        d.readBy.length > 0 && h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 12.5, color: muted } },
          h("span", null, "Read by"),
          d.readBy.map((r) => h("span", { key: r, style: { padding: "1px 8px", borderRadius: 6, background: "#f1f1ed", color: body } }, r))),
        d.legend.length > 0
          ? h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 } },
              h("span", { style: { fontSize: 12.5, color: muted, marginRight: 2 } }, "Legend"),
              h("button", { type: "button", "data-filter": "all", onClick: () => setOnly(null), style: chip(!only, null) }, "All"),
              d.legend.map((l) => h("button", { key: l.tag, type: "button", "data-filter": l.tag, onClick: () => setOnly(only === l.tag ? null : l.tag), style: chip(only === l.tag, l.color) },
                h("span", { style: { width: 8, height: 8, borderRadius: 4, background: COLORS[l.color].dot } }), l.label + " · " + l.n)))
          : h("div", { "data-testid": "no-legend", style: { fontSize: 12.5, color: muted } }, "No legend in this document · plain reading")),
      h("div", { style: { padding: "14px 24px 28px", display: "flex", flexDirection: "column", gap: 6 } },
        d.blocks.map((b, i) => h(Block, { key: i, b, dim: !!only && !(b.k === "m" && b.tag === only) }))));
  }

  return function DocumentsPanel({ taskId }) {
    const [state, setState] = React.useState({ loading: true, docs: [], error: "" });
    const [sel, setSel] = React.useState(null);
    const [listWidth, setListWidth] = React.useState(() => readPref("listWidth", 210));
    const [listOpen, setListOpen] = React.useState(() => readPref("listOpen", true));
    React.useEffect(() => writePref("listWidth", listWidth), [listWidth]);
    React.useEffect(() => writePref("listOpen", listOpen), [listOpen]);
    // Drag the line between the list and the document to resize the list.
    const startDrag = (e) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = listWidth;
      const move = (ev) => setListWidth(clampListWidth(w0 + ev.clientX - x0));
      const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    };
    React.useEffect(() => {
      let live = true;
      setState({ loading: true, docs: [], error: "" });
      loadDocs(host, taskId).then((r) => { if (live) setState({ loading: false, ...r }); });
      return () => { live = false; };
    }, [taskId]);
    const cur = state.docs.find((d) => d.id === sel) || state.docs[0];
    const note = (msg) => h("div", { style: { padding: 24, fontSize: 13.5, color: muted, fontFamily: font } }, msg);
    if (state.loading) return note("Loading documents…");
    if (!cur) return note(state.error ? "Could not read the card folder: " + state.error : "No documents on this card yet.");
    return h("div", { "data-testid": "documents-panel", style: { display: "flex", height: "100%", overflow: "hidden", fontFamily: font, color: body, background: "#fdfdfb" } },
      listOpen && h("div", { "data-testid": "doc-list", style: { flex: "0 0 " + listWidth + "px", width: listWidth, minWidth: 0, overflow: "auto", background: "#fafaf8", padding: 8, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 2 } },
        state.docs.map((d) => h(Item, { key: d.id, d, active: d.id === cur.id, onPick: () => setSel(d.id) })),
        state.error && h("div", { style: { padding: 8, fontSize: 12.5, color: "#a1281d" } }, "Card folder: " + state.error)),
      listOpen && h("div", { "data-testid": "list-resizer", role: "separator", "aria-orientation": "vertical", title: "Drag to resize the list", onPointerDown: startDrag,
        style: { flex: "0 0 5px", cursor: "col-resize", background: "linear-gradient(to right, transparent 2px, #e8e8e3 2px, #e8e8e3 3px, transparent 3px)" } }),
      h(Viewer, { d: cur, listOpen, onToggleList: () => setListOpen(!listOpen) }));
  };
}

const definition = {
  initialize(registry, host) {
    registry.registerTaskPanel({ id: "documents", title: "Documents", icon: "book", Component: makeView(host) });
  },
  destroy() {},
  internals: { clampListWidth, readPref, parseLegend, parseBlocks, buildDoc, formatTokens, estimateTokens, titleFromName, loadDocs, makeView },
};

window.registerKandevPlugin(PLUGIN_ID, definition);
