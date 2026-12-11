// Editor back: two arrows in the file editor's tab bar, beside split and maximise.
//   Back (ctrl+-)          returns to where you jumped from, even in the same file.
//   Previous file (ctrl+[) returns to the last other file you were in.
//
// Kandev gives plugins no access to its file tabs or editors, so this reaches them
// through React's internals: dockview's api (tab groups, panels) and each Monaco
// editor instance. If a Kandev update moves those, the arrows stay hidden; nothing
// else is touched. Jumps to a file that is no longer open go through Monaco's own
// editor opener, which Kandev wires to its "open file at line".
const PLUGIN_ID = "kandev-plugin-editor-nav";
const JUMP_LINES = 8; // a cursor move this far, or a programmatic one, counts as a jump
const MAX_HISTORY = 100;

const SESSION_MODEL = /^file:\/\/\/__kandev_session_model__\/s-[0-9a-f]+\/l(\/.*)$/;

function fiberOf(node) {
  const k = node && Object.keys(node).find((x) => x.startsWith("__reactFiber$"));
  return k ? node[k] : null;
}

// Walks React fibers upward from a DOM node and returns the first hook value that passes test.
function findInFibers(node, test, maxUp = 60) {
  for (let n = node; n; n = n.parentElement) {
    for (let f = fiberOf(n), i = 0; f && i < maxUp; f = f.return, i++) {
      for (let st = f.memoizedState, j = 0; st && j < 40; st = st.next, j++) {
        const v = st.memoizedState;
        if (test(v)) return v;
        if (v && test(v.current)) return v.current;
      }
    }
  }
  return null;
}

let dockview = null;
function getDockview() {
  if (dockview && Array.isArray(dockview.groups)) return dockview;
  const start = document.querySelector(".dv-groupview");
  dockview = start ? findInFibers(start, (x) => x && typeof x === "object" && typeof x.getPanel === "function" && Array.isArray(x.groups)) : null;
  if (dockview && !dockview.__navWatched && typeof dockview.onDidActivePanelChange === "function") {
    dockview.__navWatched = true;
    dockview.onDidActivePanelChange(() => setTimeout(sync, 0));
  }
  return dockview;
}

function editorOf(el) {
  return findInFibers(el, (x) => x && typeof x === "object" && typeof x.getPosition === "function" && typeof x.getModel === "function" && typeof x.onDidChangeCursorPosition === "function", 40);
}

function allEditors() {
  return [...document.querySelectorAll(".monaco-editor")].map((el) => ({ el, ed: editorOf(el) })).filter((x) => x.ed && x.ed.getModel());
}

// A real file URI for a model: Kandev keys open files by session; the path is the tail.
function fileKey(model) {
  const s = String(model.uri);
  const m = s.match(SESSION_MODEL);
  return m ? "file://" + m[1] : s;
}
const baseName = (key) => decodeURIComponent(key.split("/").pop() || key);

// ---- history ----
let history = [];
let idx = -1;
let navigating = false;
const freshModel = new WeakMap(); // editor -> when its model changed (the next jump is the landing)

function record(ed, line, source) {
  const model = ed.getModel();
  if (!model) return;
  const key = fileKey(model);
  const cur = history[idx];
  const landing = Date.now() - (freshModel.get(ed) || 0) < 800;
  const small = cur && cur.key === key && Math.abs(cur.line - line) < JUMP_LINES && source !== "api";
  if (navigating || small || (landing && cur && cur.key === key)) {
    if (cur && cur.key === key) cur.line = line;
    renderAll();
    return;
  }
  if (cur && cur.key === key && cur.line === line) return;
  history = history.slice(0, idx + 1);
  history.push({ key, line });
  if (history.length > MAX_HISTORY) history = history.slice(-MAX_HISTORY);
  idx = history.length - 1;
  renderAll();
}

const watched = new WeakSet();
function watch(ed) {
  if (watched.has(ed)) return;
  watched.add(ed);
  ed.onDidChangeCursorPosition((e) => record(ed, e.position.lineNumber, e.source));
  ed.onDidChangeModel(() => {
    freshModel.set(ed, Date.now());
    const pos = ed.getPosition();
    record(ed, pos ? pos.lineNumber : 1, "model");
  });
  ed.onDidFocusEditorText(() => { const pos = ed.getPosition(); record(ed, pos ? pos.lineNumber : 1, "focus"); });
  const pos = ed.getPosition();
  if (idx < 0) record(ed, pos ? pos.lineNumber : 1, "start");
}

function previousFileIndex() {
  const cur = history[idx];
  for (let i = idx - 1; i >= 0; i--) if (!cur || history[i].key !== cur.key) return i;
  return -1;
}

function go(i) {
  const target = history[i];
  if (!target) return;
  idx = i;
  navigating = true;
  setTimeout(() => { navigating = false; renderAll(); }, 900);
  const api = getDockview();
  const open = allEditors().find((x) => fileKey(x.ed.getModel()) === target.key);
  if (open) {
    if (api) {
      const panel = api.panels.find((p) => p.view && p.view.content && p.view.content.element && p.view.content.element.contains(open.el));
      if (panel) panel.api.setActive();
    }
    open.ed.setPosition({ lineNumber: target.line, column: 1 });
    open.ed.revealLineInCenter(target.line);
    open.ed.focus();
  } else {
    // Not open any more: Monaco's opener, which Kandev routes to "open file at line".
    const any = allEditors()[0];
    const svc = any && any.ed._codeEditorService;
    if (!svc || typeof svc.openCodeEditor !== "function") return;
    const Uri = any.ed.getModel().uri.constructor;
    svc.openCodeEditor({ resource: Uri.parse(target.key), options: { selection: { startLineNumber: target.line, startColumn: 1 } } }, any.ed);
  }
  renderAll();
}
const back = () => { if (idx > 0) go(idx - 1); };
const previousFile = () => { const i = previousFileIndex(); if (i >= 0) go(i); };

// ---- the arrows, in the header of each group whose active tab is a file ----
const ARROW = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 3 5 8l5 5"></path></svg>';
const DOUBLE = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8.5 3 3.5 8l5 5M13.5 3l-5 5 5 5"></path></svg>';

function makeButton(label, svg, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.innerHTML = svg;
  b.setAttribute("aria-label", label);
  b.style.cssText = "width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:none;border-radius:5px;background:none;color:var(--foreground);cursor:pointer;padding:0";
  b.addEventListener("mouseenter", () => { if (!b.disabled) b.style.background = "var(--muted)"; });
  b.addEventListener("mouseleave", () => { b.style.background = "none"; });
  b.addEventListener("mousedown", (e) => e.stopPropagation()); // keep dockview from treating it as a tab drag
  b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); onClick(); });
  return b;
}

function renderInto(box) {
  const [bBack, bFile] = box.querySelectorAll("button");
  const prev = history[idx - 1];
  const fi = previousFileIndex();
  const set = (btn, target, word, keys) => {
    btn.disabled = !target;
    btn.style.opacity = target ? "1" : "0.35";
    btn.style.cursor = target ? "pointer" : "default";
    btn.title = target ? `${word} ${baseName(target.key)}:${target.line} (${keys})` : `${word}: nothing yet (${keys})`;
  };
  set(bBack, prev, "Back to", "⌃−");
  set(bFile, fi >= 0 ? history[fi] : null, "Previous file", "⌃[");
}

function renderAll() {
  document.querySelectorAll("[data-editor-nav]").forEach(renderInto);
}

function sync() {
  const api = getDockview();
  if (!api) return;
  allEditors().forEach((x) => watch(x.ed));
  for (const g of api.groups) {
    const header = g.element && g.element.querySelector(".dv-right-actions-container");
    if (!header) continue;
    const isFile = g.activePanel && /file-editor/.test(g.activePanel.api.component || "");
    let box = header.querySelector("[data-editor-nav]");
    if (!isFile) { if (box) box.remove(); continue; }
    if (!box) {
      box = document.createElement("span");
      box.setAttribute("data-editor-nav", "");
      box.style.cssText = "display:inline-flex;align-items:center;gap:2px;margin-right:6px;padding-right:6px;border-right:1px solid var(--border)";
      box.append(makeButton("Back", ARROW, back), makeButton("Previous file", DOUBLE, previousFile));
      header.prepend(box);
    }
    renderInto(box);
  }
}

let timer = null;
window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry) {
    registry.registerKeybinding("back", (e) => { if (e && e.preventDefault) e.preventDefault(); back(); });
    registry.registerKeybinding("previous-file", (e) => { if (e && e.preventDefault) e.preventDefault(); previousFile(); });
    timer = setInterval(sync, 1000);
    sync();
  },
  destroy() {
    if (timer) clearInterval(timer);
    timer = null;
    document.querySelectorAll("[data-editor-nav]").forEach((b) => b.remove());
  },
});
