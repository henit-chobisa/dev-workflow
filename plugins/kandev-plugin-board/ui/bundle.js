// Home board: restyles the Kandev Home board. The look is in plugin.css (keyed on
// Kandev's stable data-testid / data-* hooks). This file adds only what CSS cannot:
//   - rows 1, 3 and 4 of each task card, drawn in the `task-card-tags` slot;
//   - "N need you" / "N agent working" in each workflow header (the one node added by script);
//   - two attributes on each step lane: data-kb-last (last step) and data-kb-empty (no cards).
// Data comes from Kandev's own REST API in the same origin: one list call per kind,
// never one call per card. Uninstalling the plugin removes the stylesheet and the slot.
const PLUGIN_ID = "kandev-plugin-board";
const POLL_MS = 5000;

// ---------- pure helpers (also exported for tests) ----------

/** "your-org/your-app" -> "your-app" */
export function repoShortName(name) {
  if (!name) return "";
  const parts = String(name).split("/");
  return parts[parts.length - 1];
}

/** Time since an ISO timestamp: "now", "5 min", "20 h", "1 day", "2 days". */
export function timeAgo(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const min = Math.floor(Math.max(0, now - t) / 60000);
  if (min < 1) return "now";
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60);
  if (h < 24) return h + " h";
  const d = Math.floor(h / 24);
  return d + (d === 1 ? " day" : " days");
}

/** "+1,234 −56" */
export function formatDiff(additions, deletions) {
  if (!additions && !deletions) return "";
  return "+" + (additions || 0).toLocaleString("en-US") + " −" + (deletions || 0).toLocaleString("en-US");
}

/**
 * Who needs to act on a task: "needs" (session waits for input on a step that is
 * not the last), "working" (session running), "done" (last step), or "".
 */
export function cardState(task, isLast) {
  if (isLast) return "done";
  const s = task && task.primary_session_state;
  if (s === "WAITING_FOR_INPUT") return "needs";
  if (s === "RUNNING" || s === "STARTING") return "working";
  return "";
}

/** Checks chip: text and tone ("bad" | "good" | "neutral"), or null when no PR checks. */
export function checksChip(pr) {
  if (!pr || !pr.checks_total) return null;
  const text = pr.checks_passing + " of " + pr.checks_total + " checks";
  if (pr.checks_state === "failure" || pr.checks_state === "failed") return { text, tone: "bad" };
  if (pr.checks_passing === pr.checks_total) return { text, tone: "good" };
  return { text, tone: "neutral" };
}

/** Per-workflow attention text for the header band, or null. */
export function attention(tasks, lastStepIds) {
  let needs = 0;
  let working = 0;
  for (const t of tasks) {
    const st = cardState(t, lastStepIds.has(t.workflow_step_id));
    if (st === "needs") needs++;
    else if (st === "working") working++;
  }
  if (needs) return { text: needs + " need you", tone: "needs" };
  if (working) return { text: working + " agent working", tone: "working" };
  return null;
}

/** First open PR of a task, else its first PR. */
export function pickPR(list) {
  if (!list || !list.length) return null;
  return list.find((p) => p.state === "open") || list[0];
}

// ---------- store ----------

function createStore(getWorkspaceId) {
  const state = {
    tasks: new Map(), // id -> task
    prs: new Map(), // task id -> pr
    repos: new Map(), // repository id -> short name
    lastSteps: new Set(), // step ids that are the last of their workflow
    loaded: false,
  };
  const listeners = new Set();
  let timer = null;
  let inflight = false;

  async function json(path) {
    const r = await fetch(path, { credentials: "include" });
    if (!r.ok) throw new Error(path + " " + r.status);
    return r.json();
  }

  async function refresh() {
    const ws = getWorkspaceId();
    if (!ws || inflight) return;
    inflight = true;
    try {
      const q = encodeURIComponent(ws);
      const [tasks, prs, repos, workflows] = await Promise.all([
        json("/api/v1/workspaces/" + q + "/tasks?page=1&page_size=500"),
        json("/api/v1/github/task-prs?workspace_id=" + q).catch(() => ({ task_prs: {} })),
        json("/api/v1/workspaces/" + q + "/repositories").catch(() => ({ repositories: [] })),
        json("/api/v1/workspaces/" + q + "/workflows").catch(() => ({ workflows: [] })),
      ]);
      const lastSteps = new Set(state.lastSteps);
      await Promise.all(
        (workflows.workflows || []).map((w) =>
          json("/api/v1/workflows/" + encodeURIComponent(w.id) + "/workflow/steps")
            .then((d) => {
              const steps = (d.steps || []).slice().sort((a, b) => a.position - b.position);
              steps.forEach((s) => lastSteps.delete(s.id));
              if (steps.length) lastSteps.add(steps[steps.length - 1].id);
            })
            .catch(() => {}),
        ),
      );
      state.tasks = new Map((tasks.tasks || []).map((t) => [t.id, t]));
      state.prs = new Map(Object.entries(prs.task_prs || {}).map(([id, list]) => [id, pickPR(list)]));
      state.repos = new Map((repos.repositories || []).map((r) => [r.id, repoShortName(r.name)]));
      state.lastSteps = lastSteps;
      state.loaded = true;
      listeners.forEach((l) => l());
    } catch (_) {
      // keep the last good data; the next poll retries
    } finally {
      inflight = false;
    }
  }

  function start() {
    if (timer) return;
    refresh();
    timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, POLL_MS);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return {
    state,
    refresh,
    start,
    stop,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

// ---------- card rows (slot component) ----------

function prioLabel(p) {
  return p === "high" ? "High priority" : p === "low" ? "Low priority" : "Medium priority";
}

function makeCardRows(host, store) {
  const h = host.jsx;
  const React = host.React;
  const CHIP = { needs: "Needs you", working: "Agent working", done: "Done" };

  function PrioIcon({ priority }) {
    const third = priority === "high" ? "#55554f" : "#d6d6d0";
    return h(
      "svg",
      { className: "kb-prio", width: 16, height: 16, viewBox: "0 0 16 16", role: "img", "aria-label": prioLabel(priority) },
      h("rect", { x: 2, y: 10, width: 3, height: 4, rx: 1, fill: "#55554f" }),
      h("rect", { x: 6.5, y: 6, width: 3, height: 8, rx: 1, fill: "#55554f" }),
      h("rect", { x: 11, y: 2, width: 3, height: 12, rx: 1, fill: third }),
    );
  }

  return function CardRows(props) {
    const [, bump] = React.useReducer((n) => n + 1, 0);
    React.useEffect(() => store.subscribe(bump), []);
    const s = store.state;
    const taskId = props && props.slotProps ? props.slotProps.taskId : props && props.taskId;
    const task = s.tasks.get(taskId);
    if (!task) return null;
    const isLast = s.lastSteps.has(task.workflow_step_id);
    const st = cardState(task, isLast);
    const pr = s.prs.get(task.id) || null;
    const summaryPR = task.status_summary && task.status_summary.pull_request;
    const prNumber = pr ? pr.pr_number : summaryPR && summaryPR.number;
    const names = [];
    for (const r of task.repositories || []) {
      const n = s.repos.get(r.repository_id);
      if (n && !names.includes(n)) names.push(n);
    }
    const ref = names.join(", ") + (prNumber ? (names.length ? " #" : "#") + prNumber : "");
    const next =
      st === "needs"
        ? "Needs you"
        : st === "working"
          ? (task.primary_agent_name || "Agent") + " is working"
          : "";
    const checks = checksChip(pr);
    const diff = pr ? formatDiff(pr.additions, pr.deletions) : "";
    const ago = timeAgo(task.updated_at);

    const children = [
      h("div", { className: "kb-row1", key: "r1" }, h("span", { className: "kb-ref" }, ref), h(PrioIcon, { priority: task.priority })),
    ];
    if (next) {
      children.push(
        h(
          "div",
          { className: "kb-next kb-" + st, key: "r3" },
          h("span", { className: "kb-dot" + (st === "working" ? " kb-pulse" : "") }),
          h("span", null, next),
        ),
      );
    }
    const row4 = [];
    if (CHIP[st]) row4.push(h("span", { className: "kb-chip", key: "chip" }, CHIP[st]));
    if (checks) row4.push(h("span", { className: "kb-chip kb-checks kb-" + checks.tone, key: "checks" }, checks.text));
    if (diff) row4.push(h("span", { className: "kb-diff", key: "diff" }, diff));
    row4.push(h("span", { className: "kb-grow", key: "grow" }));
    if (ago) row4.push(h("span", { className: "kb-ago", key: "ago" }, ago));
    children.push(h("div", { className: "kb-row4", key: "r4" }, row4));

    return h("div", { className: "kb-slot", "data-kb-state": st, "data-kb-done": isLast ? "1" : undefined }, children);
  };
}

// ---------- DOM decorations ----------

function decorate(store) {
  const s = store.state;
  if (!s.loaded) return;
  // lanes: last step + empty
  const counts = new Map();
  for (const t of s.tasks.values()) counts.set(t.workflow_step_id, (counts.get(t.workflow_step_id) || 0) + 1);
  document.querySelectorAll('[data-testid="desktop-kanban-lane-grid"] > [data-kanban-step-id]').forEach((el) => {
    const id = el.getAttribute("data-kanban-step-id");
    setAttr(el, "data-kb-last", s.lastSteps.has(id) ? "1" : null);
    setAttr(el, "data-kb-empty", counts.get(id) ? null : "1");
  });
  // workflow headers
  document.querySelectorAll('[data-testid^="workflow-lane-"]').forEach((lane) => {
    const wf = lane.getAttribute("data-workflow-id");
    const header = lane.querySelector('[data-testid="swimlane-header"]');
    if (!wf || !header) return;
    const tasks = [];
    for (const t of s.tasks.values()) if (t.workflow_id === wf) tasks.push(t);
    const a = attention(tasks, s.lastSteps);
    let el = header.querySelector(":scope > .kb-attn");
    if (!a) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement("span");
      el.className = "kb-attn";
      header.appendChild(el);
    }
    if (el.textContent !== a.text) el.textContent = a.text;
    setAttr(el, "data-tone", a.tone);
  });
}

function setAttr(el, name, value) {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

function startDecorating(store) {
  let raf = 0;
  const run = () => {
    raf = 0;
    observer.disconnect();
    try {
      decorate(store);
    } finally {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(run);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  const off = store.subscribe(schedule);
  schedule();
  return () => {
    off();
    observer.disconnect();
    if (raf) cancelAnimationFrame(raf);
    document.querySelectorAll(".kb-attn").forEach((n) => n.remove());
    document.querySelectorAll("[data-kb-last],[data-kb-empty]").forEach((n) => {
      n.removeAttribute("data-kb-last");
      n.removeAttribute("data-kb-empty");
    });
  };
}

// ---------- stuck title preview ----------

const PREVIEW = '[data-testid="task-title-hover-card"]';
const PREVIEW_TRIGGER = '[data-testid="task-title-preview-trigger"]';
const STUCK_MS = 400;

/**
 * Kandev's title preview can miss the pointer-leave of a fast exit and stay open over
 * the next card. When the pointer has been outside both the title and the preview for
 * STUCK_MS, close it the way Escape does. A preview opened from the keyboard (focus
 * inside it or on its title) is left alone.
 */
function startPreviewGuard() {
  let timer = 0;
  const inside = (el) => !!(el && el.closest && (el.closest(PREVIEW) || el.closest(PREVIEW_TRIGGER)));
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = 0;
  };
  const onMove = (e) => {
    clear();
    if (!document.querySelector(PREVIEW) || inside(e.target)) return;
    timer = setTimeout(() => {
      timer = 0;
      if (!document.querySelector(PREVIEW) || inside(document.activeElement)) return;
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
    }, STUCK_MS);
  };
  document.addEventListener("pointermove", onMove, true);
  return () => {
    document.removeEventListener("pointermove", onMove, true);
    clear();
  };
}

// ---------- plugin ----------

if (globalThis.__KANDEV_BOARD_TEST__) {
  globalThis.__kandevBoardTest = { repoShortName, timeAgo, formatDiff, cardState, checksChip, attention, pickPR };
}

let teardown = null;

window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry, host) {
    const store = createStore(() => host.context.getActiveWorkspaceId());
    const offWorkspace = host.context.subscribeActiveWorkspace(() => store.refresh());
    store.start();
    const stopDecorating = startDecorating(store);
    const stopGuard = startPreviewGuard();
    registry.registerComponent("task-card-tags", makeCardRows(host, store));
    teardown = () => {
      offWorkspace();
      store.stop();
      stopDecorating();
      stopGuard();
    };
  },
  destroy() {
    if (teardown) teardown();
    teardown = null;
  },
});
