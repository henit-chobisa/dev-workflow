// Shared helpers for probe files. Each test makes its OWN task so five can run at once.
import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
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
    await page.addInitScript(([t, e]) => { localStorage.setItem("your-app.token", t); localStorage.setItem("your-app.expires", e); }, [seed.token, seed.expiresAt]);
    await use(page);
  },
});
// Screenshot only after the app has drawn (a shot of "Loading your app..." proves nothing).
export async function shot(page, name) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.getByText("Loading your app", { exact: false })).toHaveCount(0, { timeout: 30_000 });
  await page.screenshot({ path: join(process.env.VP_EVID, `${name}.png`), fullPage: false });
}
