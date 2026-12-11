// Claude accounts popup: a chip in the session top bar (full task view) and in
// the message box row (peek and full view). Clicking it opens a card with each
// account's 5-hour and weekly usage, a Use button, and the Auto-switch toggle.
// The backend does the reading and switching; this file only draws and calls
// its authenticated webhooks.

const PLUGIN_ID = "kandev-plugin-accounts";
const listeners = new Set();
let snapshot = null;
let timer = null;

function short(label) {
  return String(label || "") || "none";
}

function color(p) {
  if (p == null) return "var(--muted-foreground)";
  if (p >= 100) return "#b4532a";
  if (p >= 80) return "#c98a2b";
  return "#6f8f6a";
}

function resetText(iso, limited) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const t = sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(" ", "")
    : d.toLocaleDateString([], { weekday: "short" });
  return (limited ? "until " : "resets ") + t;
}

function publish(next) {
  snapshot = next;
  listeners.forEach((fn) => fn(next));
}

async function call(host, key, body) {
  const init = body === undefined ? { method: "GET" } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  const res = await host.api.fetch("webhooks/" + key, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "request failed");
  publish(data);
  return data;
}

function ensurePolling(host) {
  if (timer) return;
  const tick = () => call(host, "status").catch(() => {});
  tick();
  timer = setInterval(tick, 60000);
}

function useSnapshot(host) {
  const [s, set] = host.React.useState(snapshot);
  host.React.useEffect(() => {
    listeners.add(set);
    ensurePolling(host);
    return () => listeners.delete(set);
  }, []);
  return s;
}

function Bar(h, pct, fill) {
  return h("span", { style: { height: 5, borderRadius: 3, background: "var(--border)", display: "block" } },
    h("span", { style: { display: "block", height: 5, borderRadius: 3, width: Math.min(pct || 0, 100) + "%", background: fill } }));
}

function makeWidget(host, placement) {
  const h = host.jsx;
  const React = host.React;

  return function AccountsWidget() {
    const s = useSnapshot(host);
    const [open, setOpen] = React.useState(false);
    const [busy, setBusy] = React.useState("");
    const [err, setErr] = React.useState("");
    const btn = React.useRef(null);
    const card = React.useRef(null);
    const [pos, setPos] = React.useState(null);

    const ui = host.ui || {};
    const hasMenu = !!(ui.DropdownMenu && ui.DropdownMenuTrigger && ui.DropdownMenuContent);

    React.useEffect(() => {
      if (!open) return;
      call(host, "status").catch(() => {});
      if (hasMenu) return;
      const r = btn.current && btn.current.getBoundingClientRect();
      if (r) {
        const width = 340;
        const start = placement === "up" ? r.left : r.right - width;
        const left = Math.max(8, Math.min(start, window.innerWidth - width - 8));
        setPos(placement === "up"
          ? { left, bottom: window.innerHeight - r.top + 8 }
          : { left, top: r.bottom + 8 });
      }
      const away = (e) => {
        if (card.current && !card.current.contains(e.target) && btn.current && !btn.current.contains(e.target)) setOpen(false);
      };
      const esc = (e) => { if (e.key === "Escape") setOpen(false); };
      document.addEventListener("mousedown", away);
      document.addEventListener("keydown", esc);
      return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
    }, [open]);

    const accounts = (s && s.accounts) || [];
    const active = accounts.find((a) => a.active);
    const activeFive = active && active.five_hour ? Math.round(active.five_hour.percent) : null;

    const run = (key, body, tag) => {
      setBusy(tag); setErr("");
      call(host, key, body).catch((e) => setErr(e.message)).finally(() => setBusy(""));
    };

    const chip = h("button", {
      ref: btn, type: "button", "aria-label": "Claude accounts", "aria-expanded": open,
      onClick: hasMenu ? undefined : () => setOpen(!open),
      style: {
        display: "flex", alignItems: "center", gap: 7, height: 28, padding: "0 9px", cursor: "pointer",
        border: "1px solid var(--border)", borderRadius: 7, background: "var(--card)", color: "var(--foreground)", font: "inherit", fontSize: 12.5,
      },
    },
      h("span", { style: { width: 8, height: 8, borderRadius: "50%", background: color(activeFive) } }),
      h("span", null, active ? short(active.label) : (s ? "pick" : "…")),
      activeFive != null ? h("span", { style: { color: "var(--muted-foreground)" } }, activeFive + "%") : null,
    );

    if (!hasMenu && (!open || !pos)) return chip;

    const row = (a) => {
      const five = a.five_hour, week = a.seven_day;
      const fp = five ? Math.round(five.percent) : null, wp = week ? Math.round(week.percent) : null;
      const limited = fp != null && fp >= 100;
      return h("div", { key: a.label, style: { display: "flex", flexDirection: "column", gap: 6, padding: 10, borderRadius: 8, background: a.active ? "var(--muted)" : "transparent" } },
        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
          h("span", { style: { display: "flex", alignItems: "center", gap: 7 } },
            h("span", { style: { width: 7, height: 7, borderRadius: "50%", background: color(fp) } }),
            h("span", { style: { fontWeight: 500 } }, a.label),
            a.active ? h("span", { style: { fontSize: 12, color: "var(--muted-foreground)" } }, "in use") : null,
            a.emergency ? h("span", { style: { fontSize: 12, color: "var(--muted-foreground)" } }, "emergency only") : null,
          ),
          !a.active && !limited && !a.error ? h("button", {
            type: "button", disabled: !!busy, onClick: () => run("use", { label: a.label }, a.label),
            style: { height: 24, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 6, background: "var(--card)", color: "var(--foreground)", fontSize: 12, cursor: "pointer" },
          }, busy === a.label ? "…" : "Use") : null,
        ),
        a.error
          ? h("div", { style: { fontSize: 12, color: "#b4532a" } }, a.error)
          : h("div", { style: { display: "grid", gridTemplateColumns: "44px minmax(0,1fr) 132px", whiteSpace: "nowrap", alignItems: "center", gap: 8, fontSize: 12, color: "var(--muted-foreground)" } },
            h("span", null, "5-hour"), Bar(h, fp, color(fp)), h("span", { style: { textAlign: "right" } }, (fp ?? "–") + "% · " + resetText(five && five.resets_at, limited)),
            h("span", null, "Week"), Bar(h, wp, "var(--muted-foreground)"), h("span", { style: { textAlign: "right" } }, (wp ?? "–") + "% · " + resetText(week && week.resets_at, wp != null && wp >= 100)),
          ),
      );
    };

    const toggle = h("button", {
      type: "button", "aria-label": "Auto-switch", "aria-pressed": !!(s && s.auto), disabled: !!busy,
      onClick: () => run("auto", { on: !(s && s.auto) }, "auto"),
      style: { width: 34, height: 20, borderRadius: 10, border: "none", position: "relative", cursor: "pointer", background: s && s.auto ? "var(--foreground)" : "var(--border)" },
    }, h("span", { style: { position: "absolute", top: 3, left: s && s.auto ? 17 : 3, width: 14, height: 14, borderRadius: "50%", background: "var(--card)" } }));

    const cardStyle = {
        width: 340, boxSizing: "border-box", padding: 14,
        background: "var(--popover, var(--card))", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: 12,
        boxShadow: "0 8px 28px rgba(0,0,0,0.12)", display: "flex", flexDirection: "column", gap: 10, fontSize: 13,
    };
    const body = [
      h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
        h("span", { style: { fontWeight: 500 } }, "Claude accounts"),
        h("span", { style: { display: "flex", alignItems: "center", gap: 8, color: "var(--muted-foreground)" } }, "Auto-switch", toggle),
      ),
      accounts.length ? accounts.map(row) : h("div", { style: { color: "var(--muted-foreground)" } }, s ? "No accounts set. Add them in Settings › Plugins › Claude accounts." : "Loading…"),
      s && s.notice ? h("div", { style: { fontSize: 12, padding: "8px 10px", borderRadius: 8, background: "var(--muted)" } }, s.notice) : null,
      err ? h("div", { style: { fontSize: 12, color: "#b4532a" } }, err) : null,
      h("button", {
        type: "button", disabled: !!busy, onClick: () => run("refresh", {}, "refresh"),
        style: { alignSelf: "flex-start", padding: 0, border: "none", background: "none", color: "var(--muted-foreground)", fontSize: 12, cursor: "pointer", textDecoration: "underline" },
      }, busy === "refresh" ? "Refreshing…" : "Refresh now"),
    ];

    if (hasMenu) {
      return h(ui.DropdownMenu, { open, onOpenChange: setOpen, modal: false },
        h(ui.DropdownMenuTrigger, { asChild: true }, chip),
        h(ui.DropdownMenuContent, {
          side: placement === "up" ? "top" : "bottom", align: "end", sideOffset: 8, collisionPadding: 8,
          "aria-label": "Claude accounts", style: cardStyle,
        }, ...body));
    }
    const popup = h("div", { ref: card, role: "dialog", "aria-label": "Claude accounts", style: { ...cardStyle, position: "fixed", zIndex: 1000, ...pos } }, ...body);
    return h(React.Fragment, null, chip, popup);
  };
}

// ---------------------------------------------------------------------------
// Day plan page: one card per account from the live limits (what to use it for,
// next 5 hours, this week), then the planner's timeline for tonight with a "now" line.
// ---------------------------------------------------------------------------
const BLOCK_COLORS = ["#c9d6c4", "#d5cfe0", "#e3d6bd", "#cfdbe0"];

function minutesInWindow(t, from) {
  const [h, m] = String(t || "0:0").split(":").map(Number);
  const [fh, fm] = String(from || "0:0").split(":").map(Number);
  let d = (h * 60 + m) - (fh * 60 + fm);
  if (d < 0) d += 24 * 60;
  return d;
}

function weekPace(resetIso) {
  const r = new Date(resetIso);
  if (isNaN(r)) return null;
  const left = (r - Date.now()) / (7 * 86400000);
  return Math.round(100 * (1 - Math.max(0, Math.min(1, left))));
}

function makePlanPage(host) {
  const h = host.jsx;
  const React = host.React;
  const card = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 8 };
  const muted = { color: "var(--muted-foreground)" };

  return function PlanPage() {
    const [d, setD] = React.useState(null);
    const [err, setErr] = React.useState("");
    React.useEffect(() => {
      let live = true;
      const load = () => host.api.fetch("webhooks/plan").then((r) => r.json()).then((x) => { if (live) setD(x); }).catch((e) => live && setErr(String(e.message || e)));
      load();
      const t = setInterval(load, 60000);
      return () => { live = false; clearInterval(t); };
    }, []);

    if (err) return h("div", { style: { padding: 32, ...muted } }, "Could not load the plan: " + err);
    if (!d) return h("div", { style: { padding: 32, ...muted } }, "Loading…");
    const plan = d.plan;
    const accounts = d.accounts || [];

    const clock = (iso) => { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }); };
    const header = h("div", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16 } },
      h("h1", { style: { margin: 0, fontSize: 22, fontWeight: 500 } }, "Your plan"),
      h("span", { style: { fontSize: 13, ...muted } }, plan ? `Updated ${plan.written_at} · next update ${plan.next_update}` : "The Day planner writes the timeline at 08:30 and 18:30."));

    // One card per account, from the live limits: what to use it for, then its two bars.
    const facts = accounts.map((a) => {
      const five = a.five_hour ? Math.round(a.five_hour.percent) : null;
      const week = a.seven_day ? Math.round(a.seven_day.percent) : null;
      const pace = a.seven_day ? weekPace(a.seven_day.resets_at) : null;
      return { a, five, week, pace, room: week == null || pace == null ? -999 : pace - week };
    });
    const open = facts.filter((f) => f.five != null && f.five < 100);
    const best = open.length ? open.reduce((x, y) => (y.room > x.room ? y : x)) : null;
    const cards = facts.map((f, i) => {
      const { a, five, week, pace } = f;
      const full = five != null && five >= 100;
      const ahead = week != null && pace != null && week > pace + 5;
      const verdict = full ? "Full until " + clock(a.five_hour.resets_at) : f === best ? "Use for big work" : ahead ? "Short jobs only" : "Fine for normal work";
      const tint = full ? "#e2e0ea" : f === best ? "#d9e4d5" : ahead ? "#efe2cf" : "#e3ebe0";
      const bar = full ? "#8f88b5" : ahead ? "#c9944f" : "#7f9f78";
      const why = full ? "Nothing runs here until " + clock(a.five_hour.resets_at) + "."
        : f === best ? "Most room of your accounts. Run long jobs and the overnight job here."
        : ahead ? "It has used more of its week than an even spread would by now. Keep it for quick questions."
        : "On track for the week.";
      const tag = a.label === d.active ? "in use now" : f === best ? "most room" : "";
      const fiveText = five == null ? "–" : five + "% used" + (five > 0 && a.five_hour.resets_at ? " · fresh at " + clock(a.five_hour.resets_at) : "");
      const weekText = week == null ? "–" : week + "% used · " + (ahead ? "ahead" : pace != null && week < pace - 5 ? "room to spare" : "on track");
      const line = (label, text) => h("div", { style: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 } }, h("span", null, label), h("span", { style: muted }, text));
      return h("div", { key: i, style: { ...card, gap: 14, padding: 20, borderRadius: 14 } },
        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
          h("span", { style: { fontSize: 15, fontWeight: 500 } }, a.label),
          h("span", { style: { fontSize: 12, ...muted } }, tag)),
        h("span", { style: { alignSelf: "flex-start", padding: "6px 12px", borderRadius: 999, background: tint, color: "#2d2d2d", fontSize: 14 } }, verdict),
        h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } }, line("Next 5 hours", fiveText),
          h("div", { style: { height: 8, borderRadius: 4, background: "var(--muted)", overflow: "hidden" } }, h("div", { style: { height: "100%", width: Math.min(five || 0, 100) + "%", background: bar } }))),
        h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } }, line("This week", weekText),
          h("div", { style: { position: "relative", height: 8, borderRadius: 4, background: "var(--muted)" } },
            h("div", { style: { height: "100%", borderRadius: 4, width: Math.min(week || 0, 100) + "%", background: bar } }),
            pace != null ? h("div", { title: "Even use by now", style: { position: "absolute", top: -3, left: pace + "%", width: 2, height: 14, background: "var(--foreground)" } }) : null)),
        h("p", { style: { margin: 0, fontSize: 13, lineHeight: 1.5, ...muted } }, why));
    });
    const cardRow = h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16 } }, cards);
    const tickNote = h("p", { style: { margin: "-6px 0 0", fontSize: 12, ...muted } }, "The black tick on “This week” is where you would be if you spread the week evenly. Left of it means room to spare.");

    // Your day: work on the account with the most room until the day ends, the plan's breaks, then the overnight job.
    // DAY_END is the owner's usual finish (they work about 13:00-14:00 to 21:00-22:00).
    const DAY_END = "22:00";
    const you = plan && plan.rows ? plan.rows.find((r) => r.who === "You") : null;
    const breaks = you ? (you.blocks || []).filter((b) => /break/i.test(b.text || "")) : [];
    const bestName = best ? best.a.label : "the account with the most room";
    const hm = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const working = hm >= "13:00" && hm < DAY_END;
    const dayItems = (working ? [{ time: "now – " + DAY_END, what: "Work on " + bestName }] : [])
      .concat(breaks.map((b) => ({ time: b.from, what: "Short break" })))
      .concat([{ time: DAY_END, what: "Stop. Start the overnight job on " + bestName }]);
    const habit = plan && plan.tips ? plan.tips.find((t) => /habit/i.test(t.label || "")) : null;
    const yourDay = h("div", { style: { ...card, gap: 14, padding: 20, borderRadius: 14 } },
      h("span", { style: { fontSize: 15, fontWeight: 500 } }, "Your day"),
      h("div", { style: { display: "grid", gridTemplateColumns: `repeat(${dayItems.length}, minmax(0, 1fr))`, gap: 12 } },
        dayItems.map((e, i) => h("div", { key: i, style: { display: "flex", flexDirection: "column", gap: 4, padding: "12px 14px", borderRadius: 10, background: "var(--muted)" } },
          h("span", { style: { fontSize: 18 } }, e.time),
          h("span", { style: { fontSize: 13, ...muted } }, e.what)))),
      habit ? h("p", { style: { margin: 0, fontSize: 13, lineHeight: 1.5, ...muted } }, habit.title + " " + habit.body) : null);

    let timeline = null;
    if (plan && plan.window && plan.rows) {
      const span = minutesInWindow(plan.window.to, plan.window.from) || 1;
      const ticks = [0, 1, 2, 3, 4, 5].map((i) => {
        const m = (Number(plan.window.from.split(":")[0]) * 60 + Math.round((span * i) / 5)) % 1440;
        return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
      });
      const nowHM = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
      const nowAt = minutesInWindow(nowHM, plan.window.from);
      const nowPct = nowAt <= span ? (100 * nowAt) / span : null;
      timeline = h("div", { style: { ...card, gap: 12, padding: "20px 24px 16px", borderRadius: 14 } },
        h("span", { style: { fontSize: 15, fontWeight: 500 } }, "Tonight, " + plan.window.from + " to " + plan.window.to),
        h("div", { style: { display: "grid", gridTemplateColumns: "120px minmax(0,1fr)", rowGap: 12, alignItems: "center", fontSize: 13 } },
          ...plan.rows.flatMap((row, ri) => [
            h("span", { key: "l" + ri }, row.who),
            h("div", { key: "b" + ri, style: { position: "relative", height: 34, borderRadius: 8, background: "var(--muted)" } },
              (row.blocks || []).map((b, bi) => {
                const left = Math.min(100, (100 * minutesInWindow(b.from, plan.window.from)) / span);
                const width = Math.max(1.5, Math.min(100 - left, (100 * minutesInWindow(b.to, b.from)) / span));
                return h("div", { key: bi, title: `${b.from}–${b.to} ${b.text || ""}`, style: {
                  position: "absolute", left: left + "%", width: width + "%", top: 0, bottom: 0, borderRadius: 8, overflow: "hidden", whiteSpace: "nowrap",
                  background: row.who === "You" ? "var(--border)" : BLOCK_COLORS[ri % BLOCK_COLORS.length], display: "flex", alignItems: "center", padding: "0 10px", boxSizing: "border-box", color: "var(--foreground)",
                } }, width < 4 ? "" : b.text || "");
              }),
              nowPct != null ? h("div", { style: { position: "absolute", top: -6, bottom: -6, left: nowPct + "%", width: 2, background: "var(--primary)" } }) : null),
          ]),
          h("span", { key: "ts", style: { fontSize: 12, color: "var(--primary)" } }, nowPct != null ? "now " + nowHM : ""),
          h("div", { key: "tk", style: { display: "flex", justifyContent: "space-between", fontSize: 12, ...muted } }, ticks.map((t, i) => h("span", { key: i }, t))),
        ));
    }

    return h("div", { style: { maxWidth: 1180, margin: "0 auto", padding: "32px 32px 48px", display: "flex", flexDirection: "column", gap: 22, fontSize: 14, color: "var(--foreground)" } },
      header, cardRow, tickNote, yourDay, timeline);
  };
}

window.registerKandevPlugin(PLUGIN_ID, {
  initialize(registry, host) {
    registry.registerComponent("chat-input-actions", makeWidget(host, "up"));
    registry.registerNavItem({ id: "day-plan", label: "Day plan", path: "/day-plan", icon: "chart", section: "main" });
    registry.registerRoute("/day-plan", makePlanPage(host), { topbar: { subtitle: "Your Claude limits and your day" } });
  },
  destroy() {
    if (timer) clearInterval(timer);
    timer = null;
    listeners.clear();
    snapshot = null;
  },
});
