// Shared helpers for probe files. Each test makes its OWN task so five can run at once.
import { test as base, expect } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
export { expect };
const seed = JSON.parse(readFileSync(join(process.env.VP_RUN_DIR, "seed.json"), "utf8")); // token: never printed
export const api = async (path, { method = "GET", body, token = seed.token } = {}) => {
  const r = await fetch(`${process.env.VP_API_URL}/v1${path}`, { method, body: body && JSON.stringify(body),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const SETTLED = new Set(["delivered", "failed", "cancelled", "waiting"]);
// Wait for a task to settle. newTurn: it was just followed up or steered, so first see it leave "settled".
export async function settle(taskId, { newTurn = false, timeout = 280_000 } = {}) {
  const t0 = Date.now(); let left = !newTurn;
  for (;;) {
    const { data } = await api(`/tasks/${taskId}`);
    if (!left && !SETTLED.has(data.status)) left = true;
    if (left && SETTLED.has(data.status)) return data;
    if (!left && Date.now() - t0 > 30_000) left = true;
    if (Date.now() - t0 > timeout) throw new Error(`task ${taskId} still ${data.status} after ${timeout / 1000}s (see GOTCHAS.md)`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
export const test = base.extend({
  page: async ({ page }, use) => {   // signed in as the seed account
    await page.addInitScript(([t, e]) => { localStorage.setItem("your_app.token", t); localStorage.setItem("your_app.expires", e); }, [seed.token, seed.expiresAt]);
    await use(page);
  },
});
// Screenshot only after the app has drawn (a shot of "Loading your app..." proves nothing).
export async function shot(page, name) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.getByText("Loading your app", { exact: false })).toHaveCount(0, { timeout: 30_000 });
  await page.screenshot({ path: join(process.env.VP_EVID, `${name}.png`), fullPage: false });
}

// A settled task with one ready artifact, made without a model or a computer (owner, 2026-12-21: probes must
// not fail on setup). kind: "html" | "markdown". Returns { task_id, artifact_id }. Use it for every probe that
// tests the UI or that edits reach the next turn; only a probe about the agent's own answer needs a real turn.
const SAMPLE = {
  html: (t) => `<!doctype html><html><head><title>${t}</title></head><body><main><h1>${t}</h1><p>Revenue grew 12% on the quarter.</p><ul><li>New logos: 18</li><li>Churn: 1.9%</li></ul><p><a href="#notes">Notes</a></p></main></body></html>`,
  markdown: (t) => `# ${t}\n\nRevenue grew 12% on the quarter.\n\n- New logos: 18\n- Churn: 1.9%\n`,
};
let wsId;
export async function seedTask({ kind = "html", title = "Q3 board update", body } = {}) {
  wsId ??= (await api("/workspaces")).data[0].id;
  const dir = mkdtempSync(join(tmpdir(), "seed-"));
  const file = join(dir, kind === "html" ? "body.html" : "body.md");
  writeFileSync(file, body ?? SAMPLE[kind](title));
  const S = Object.fromEntries(readFileSync(join(process.env.VP_RUN_DIR, "state.env"), "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
  const env = { ...process.env, APP_CONFIG_FILE: "/nonexistent/your_app-config", APP_ENV: "dev",
    APP_WORKER_DATABASE_URL: `postgresql://your_app:your_app@127.0.0.1:${S.PG_PORT}/${S.DB}`,
    APP_API_DATABASE_URL: `postgresql+asyncpg://your_app:your_app@127.0.0.1:${S.PG_PORT}/${S.DB}`,
    APP_WORKER_S3_ENDPOINT: `http://127.0.0.1:${S.MINIO_PORT}`, APP_S3_PUBLIC_ENDPOINT: `http://127.0.0.1:${S.MINIO_PORT}` };
  const out = execFileSync(join(S.VP_ROOT, "backend/.venv/bin/python"),
    [join(process.env.VP_PROBES_HOME, "seed_task.py"), seed.email, wsId, kind, title, file],
    { cwd: join(S.VP_ROOT, "backend"), env, encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop());
}
