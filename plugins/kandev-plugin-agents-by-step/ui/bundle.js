// Agents by step: a task panel that lists every agent on the task under the
// workflow step it ran in (design B, "Steps rail", picked 2026-12-07).
//   - A step folds open and closed; jury steps show their rounds as one row.
//   - All / Active filters to running and waiting agents.
//   - Clicking an agent opens or focuses its chat tab.
//   - "Only the active agent's tab" (default on): every agent tab but the one
//     you are looking at stays closed, on every task page, rail open or not.
//   - The rail opens only from the task's + menu (Agents).
//
// Data comes from Kandev's own REST API (same origin): the task's sessions,
// its step transitions and the agent profile names. A session's step is the
// step the task was in when the session started.
//
// Kandev gives plugins no way to open a session's tab, so this reaches the
// dockview api through React's internals (as the editor-nav plugin does). If a
// Kandev update moves it, the list still shows; only opening tabs stops.
const PLUGIN_ID = "kandev-plugin-agents-by-step";
const POLL_MS = 8000;

const LIVE = new Set(["RUNNING", "STARTING", "CREATED", "WAITING_FOR_INPUT", "IDLE"]);
const KIND = {
  RUNNING: "running", STARTING: "running", CREATED: "running",
  WAITING_FOR_INPUT: "waiting", IDLE: "waiting",
  COMPLETED: "done", FAILED: "failed", CANCELLED: "stopped",
};
const WORD = { running: "Running", waiting: "Waiting for you", done: "Done", failed: "Failed", stopped: "Stopped" };
const DOT = { running: "#1f3a8a", waiting: "#b45309", done: "#2f5a2a", failed: "#8a1b17", stopped: "#8a8782" };

// ---- data ----
const getJSON = (url) => fetch(url, { credentials: "same-origin" }).then((r) => {
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
});

let profileNames = null;
async function loadProfiles() {
  if (profileNames) return profileNames;
  const d = await getJSON("/api/v1/agents");
  const list = Array.isArray(d) ? d : d.agents || [];
  profileNames = {};
  for (const a of list) for (const p of a.profiles || []) profileNames[p.id] = (p.name || "").trim();
  return profileNames;
}

async function loadTask(taskId) {
  const [s, t, names] = await Promise.all([
    getJSON(`/api/v1/tasks/${taskId}/sessions`),
    getJSON(`/api/v1/tasks/${taskId}/step-transitions`),
    loadProfiles().catch(() => ({})),
  ]);
  const sessions = (Array.isArray(s) ? s : s.sessions || []).slice()
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  const moves = (t.items || []).slice().sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
  const stepAt = (when) => {
    let name = "Before the first step";
    for (const m of moves) if (String(m.occurred_at) <= String(when)) name = m.to_workflow_step_name || name;
    return name;
  };
  // A card is in one lane at a time: only agents of the current step count as
  // active. Kandev keeps an earlier step's agent idle (not ended) when the card
  // moves on; those show as done.
  const current = moves.length ? moves[moves.length - 1].to_workflow_step_name : null;
  const groups = [];
  const byName = {};
  for (const x of sessions) {
    const step = stepAt(x.started_at);
    if (!byName[step]) { byName[step] = { name: step, jury: /jury/i.test(step), current: step === current, agents: [] }; groups.push(byName[step]); }
    const live = LIVE.has(x.state) && step === current;
    const kind = live || !LIVE.has(x.state) ? (KIND[x.state] || "stopped") : "done";
    byName[step].agents.push({
      id: x.id,
      role: names[x.agent_profile_id] || x.name || "Agent",
      kind,
      live,
      isPrimary: !!x.is_primary,
      started: x.started_at,
      ended: live ? null : x.updated_at,
    });
  }
  // Order the steps as the workflow does (Shape, Spec, Spec jury, …), not by
  // which agent started first.
  const wf = moves.length ? moves[moves.length - 1].to_workflow_id : null;
  if (wf) {
    try {
      const d = await getJSON(`/api/v1/workflows/${wf}/workflow/steps`);
      const steps = Array.isArray(d) ? d : d.steps || [];
      const pos = {};
      for (const st of steps) pos[st.name] = st.position;
      groups.sort((a, b) => (pos[a.name] ?? -1) - (pos[b.name] ?? -1));
    } catch (_) { /* keep start order */ }
  }
  return groups;
}

// ---- time words ----
function clock(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const today = new Date().toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return today ? hm : d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + hm;
}
function span(a, b) {
  const m = Math.round((new Date(b) - new Date(a)) / 60000);
  if (!(m >= 0)) return "";
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";
}

// ---- dockview (no plugin api for session tabs) ----
function fiberOf(node) {
  const k = node && Object.keys(node).find((x) => x.startsWith("__reactFiber$"));
  return k ? node[k] : null;
}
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
function dockview() {
  const start = document.querySelector(".dv-groupview");
  return start ? findInFibers(start, (x) => x && typeof x === "object" && typeof x.getPanel === "function" && Array.isArray(x.groups)) : null;
}
// Kandev switches the shown agent only on a person's press on its tab (it
// undoes a bare setActive), so after making sure the tab exists this presses it.
function pressTab(sessionId, triesLeft) {
  const el = document.querySelector(`[data-testid="session-tab-${sessionId}"]`);
  if (!el) {
    if (triesLeft > 0) setTimeout(() => pressTab(sessionId, triesLeft - 1), 100);
    return;
  }
  const o = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true };
  el.dispatchEvent(new PointerEvent("pointerdown", o));
  el.dispatchEvent(new MouseEvent("mousedown", o));
  el.dispatchEvent(new PointerEvent("pointerup", o));
  el.dispatchEvent(new MouseEvent("mouseup", o));
  el.dispatchEvent(new MouseEvent("click", o));
}
function openSession(agent) {
  const api = dockview();
  if (!api) return false;
  const id = "session:" + agent.id;
  if (!api.getPanel(id)) {
    const ref = api.panels.find((p) => String(p.id).startsWith("session:")) || api.getPanel("chat");
    api.addPanel({
      id, component: "chat", tabComponent: "sessionTab", title: agent.role,
      params: { sessionId: agent.id, isPrimary: agent.isPrimary },
      position: ref ? { referencePanel: ref.id, direction: "within" } : undefined,
    });
  }
  pressTab(agent.id, 20);
  return true;
}
// The rail belongs beside the chat, not as one more tab among the agents: when
// the panel opens inside the agents' tab group, move it into its own column
// on the left, 300 px wide. Once moved, Kandev keeps the layout.
function placeAsRail(root) {
  const api = dockview();
  if (!api || !root) return;
  const own = api.panels.find((p) => p.view && p.view.content && p.view.content.element && p.view.content.element.contains(root));
  if (!own || !own.group) return;
  const sharesWithAgents = own.group.panels.some((p) => String(p.id).startsWith("session:"));
  if (!sharesWithAgents) return;
  own.api.moveTo({ group: own.group, position: "left" });
  setTimeout(() => {
    try { own.group.api.setSize({ width: 300 }); } catch (_) { /* older dockview */ }
    own.api.setActive();
  }, 0);
}

// "Only the active agent" (default on): every agent tab but the one shown is
// closed. The agents stay in the rail and in Kandev's + menu.
const ONLY_ACTIVE_KEY = PLUGIN_ID + ":only-active-tab";
const onlyActiveOn = () => localStorage.getItem(ONLY_ACTIVE_KEY) !== "off";

function closeOtherAgentTabs(keepId) {
  const api = dockview();
  if (!api || !keepId) return 0;
  let n = 0;
  for (const p of api.panels.slice()) {
    if (String(p.id).startsWith("session:") && p.id !== "session:" + keepId) { p.api.close(); n++; }
  }
  return n;
}

// ---- the panel ----
function makePanel(host) {
  const h = host.jsx;
  const React = host.React;
  const muted = "var(--muted-foreground, #6b6863)";
  const line = "var(--border, #e6e4e0)";
  const hover = "var(--muted, #ecebe8)";

  function Dot({ kind, size = 8 }) {
    return h("span", { "aria-hidden": true, style: { width: size, height: size, borderRadius: "50%", flex: "none", background: DOT[kind] } });
  }

  return function AgentsByStepPanel(props) {
    const { taskId, sessionId } = props;
    const [groups, setGroups] = React.useState(null);
    const [error, setError] = React.useState("");
    const [onlyLive, setOnlyLive] = React.useState(false);
    const [closed, setClosed] = React.useState({});
    const [note, setNote] = React.useState("");
    const rootRef = React.useRef(null);

    const [onlyActive, setOnlyActive] = React.useState(onlyActiveOn());

    const loaded = !!groups;
    React.useEffect(() => {
      if (!loaded) return undefined;
      const t = setTimeout(() => placeAsRail(rootRef.current), 200);
      return () => clearTimeout(t);
    }, [loaded]);

    React.useEffect(() => {
      if (!taskId) return undefined;
      let alive = true;
      const load = () => loadTask(taskId).then((g) => { if (alive) { setGroups(g); setError(""); } })
        .catch((e) => { if (alive) setError(String(e.message || e)); });
      load();
      const t = setInterval(load, POLL_MS);
      return () => { alive = false; clearInterval(t); };
    }, [taskId]);

    if (error && !groups) return h("div", { style: { padding: 16, color: muted } }, "Could not load this task's agents: " + error);
    if (!groups) return h("div", { style: { padding: 16, color: muted } }, "Loading agents…");

    const all = groups.reduce((n, g) => n + g.agents.length, 0);
    const live = groups.reduce((n, g) => n + g.agents.filter((a) => a.live).length, 0);
    const shown = groups.map((g) => ({ ...g, agents: onlyLive ? g.agents.filter((a) => a.live) : g.agents })).filter((g) => g.agents.length);

    const pick = (a) => {
      if (!openSession(a)) setNote("Could not open the tab in this Kandev version."); else setNote("");
      // Switching agents makes Kandev reopen every tab; close the others again.
      if (onlyActive) [700, 1500].forEach((ms) => setTimeout(() => closeOtherAgentTabs(a.id), ms));
    };
    const segBtn = (label, on, onClick) => h("button", {
      type: "button", onClick, "aria-pressed": on,
      style: { border: "none", padding: "3px 10px", cursor: "pointer", background: on ? hover : "transparent", color: "inherit", font: "inherit" },
    }, label);

    const agentRow = (a) => {
      const on = a.id === sessionId;
      const when = a.live ? WORD[a.kind] + " · since " + clock(a.started) : WORD[a.kind] + " · " + clock(a.started) + ", " + span(a.started, a.ended);
      return h("button", {
        key: a.id, type: "button", onClick: () => pick(a), title: "Open this agent's chat",
        style: { width: "100%", display: "flex", alignItems: "flex-start", gap: 8, border: "none", borderRadius: 6,
          padding: "7px 8px 7px 22px", cursor: "pointer", textAlign: "left", color: "inherit", font: "inherit",
          background: on ? hover : "transparent" },
        onMouseEnter: (e) => { if (!on) e.currentTarget.style.background = hover; },
        onMouseLeave: (e) => { if (!on) e.currentTarget.style.background = "transparent"; },
      }, h("span", { style: { marginTop: 6, display: "inline-flex" } }, h(Dot, { kind: a.kind })),
        h("span", { style: { display: "flex", flexDirection: "column", minWidth: 0 } },
          h("span", null, a.role),
          h("span", { style: { fontSize: 12, color: muted } }, when)));
    };

    const juryRow = (g) => h("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, padding: "2px 6px 6px 22px" } },
      g.agents.map((a, i) => {
        const on = a.id === sessionId;
        const label = "Round " + (i + 1) + ": " + WORD[a.kind] + ", " + clock(a.started);
        return h("button", {
          key: a.id, type: "button", onClick: () => pick(a), title: label, "aria-label": label,
          style: { minWidth: 36, height: 28, borderRadius: 6, cursor: "pointer", font: "inherit", fontSize: 12,
            border: "1px solid " + (on ? DOT[a.kind] : line), background: on ? DOT[a.kind] : "transparent",
            color: on ? "#fff" : DOT[a.kind] },
        }, String(i + 1));
      }));

    return h("div", { ref: rootRef, style: { height: "100%", overflowY: "auto", fontSize: 13, lineHeight: 1.5 } },
      h("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "10px 12px 6px" } },
        h("span", { style: { display: "inline-flex", border: "1px solid " + line, borderRadius: 6, overflow: "hidden" } },
          segBtn("All " + all, !onlyLive, () => setOnlyLive(false)),
          segBtn("Active " + live, onlyLive, () => setOnlyLive(true))),
        h("label", {
          title: "Show one agent tab: the one you are looking at. The rest stay in this list.",
          style: { marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: muted, cursor: "pointer" },
        }, h("input", {
          type: "checkbox", checked: onlyActive,
          onChange: (e) => { const on = e.target.checked; localStorage.setItem(ONLY_ACTIVE_KEY, on ? "on" : "off"); setOnlyActive(on); },
        }), "One tab")),
      note ? h("div", { style: { padding: "0 12px 4px", fontSize: 12, color: muted } }, note) : null,
      h("div", { style: { padding: "0 6px 12px" } },
        shown.map((g) => {
          const open = !closed[g.name];
          return h("div", { key: g.name, style: { marginTop: 4 } },
            h("button", {
              type: "button", "aria-expanded": open, onClick: () => setClosed({ ...closed, [g.name]: open }),
              style: { width: "100%", display: "flex", alignItems: "center", gap: 6, border: "none", background: "none", padding: 6,
                cursor: "pointer", color: muted, font: "inherit", fontSize: 12, textAlign: "left" },
            }, h("span", { "aria-hidden": true, style: { width: 10, display: "inline-block" } }, open ? "▾" : "▸"),
              g.name,
              g.current ? h("span", { style: { fontSize: 11, color: "#1f3a8a", border: "1px solid #c9d2ea", borderRadius: 999, padding: "0 6px" } }, "card is here") : null,
              h("span", { style: { marginLeft: "auto" } }, String(g.agents.length))),
            open ? (g.jury && g.agents.length > 1 ? juryRow(g) : g.agents.map(agentRow)) : null);
        })));
  };
}

// ---- always on, whether or not the rail is open ----
// On a task page, while "Only the active agent" is on, keep just the shown
// agent's tab. The rail opens only from the + menu.
let watchTimer = null;

function activeSessionOf(api) {
  for (const g of api.groups) {
    const p = g.activePanel;
    if (p && String(p.id).startsWith("session:") && g.panels.some((x) => String(x.id).startsWith("session:"))) return String(p.id).slice(8);
  }
  return null;
}
function taskIdFromPage() {
  const m = location.pathname.match(/\/(?:t|tasks)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/);
  return m ? m[1] : null;
}
// When a task page opens (or the card moves to a new step), show the current
// step's agent; after that, whatever the person picks stays.
const focusedFor = {}; // taskId -> the step it was focused for
let focusing = false;
async function focusCurrentStep(api, taskId) {
  if (focusing) return;
  focusing = true;
  try {
    const groups = await loadTask(taskId);
    const cur = groups.find((g) => g.current);
    if (!cur || focusedFor[taskId] === cur.name) return;
    focusedFor[taskId] = cur.name;
    const agent = cur.agents.filter((a) => a.live).pop() || cur.agents[cur.agents.length - 1];
    if (agent && activeSessionOf(api) !== agent.id) openSession(agent);
  } finally {
    focusing = false;
  }
}
let lastFocusCheck = 0;
function watch() {
  if (!onlyActiveOn()) return;
  const api = dockview();
  if (!api) return;
  const taskId = taskIdFromPage();
  if (taskId && Date.now() - lastFocusCheck > POLL_MS) {
    lastFocusCheck = Date.now();
    focusCurrentStep(api, taskId).catch(() => {});
  }
  closeOtherAgentTabs(activeSessionOf(api));
}

window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry, host) {
    if (!watchTimer) watchTimer = setInterval(() => { try { watch(); } catch (_) { /* layout moved */ } }, 1500);
    registry.registerTaskPanel({
      id: "agents-by-step",
      title: "Agents",
      icon: "list-tree",
      Component: makePanel(host),
      mobileEnabled: true,
    });
  },
  destroy() {
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
  },
});
