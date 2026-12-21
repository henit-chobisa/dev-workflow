// Probe runner config (verify-app). Copied into <worktree>/web/.probes/ by scripts/probes, which
// git-excludes that folder: probes are the runner's, never committed. Reads the run's state.env.
import { defineConfig } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const run = process.env.VP_RUN_DIR;
const S = Object.fromEntries(readFileSync(join(run, "state.env"), "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
process.env.VP_API_URL = S.API_URL; process.env.VP_WEB_URL = S.WEB_URL;
export default defineConfig({
  testDir: ".", testMatch: /.*\.probe\.mjs$/,
  fullyParallel: true, workers: Number(process.env.VP_WORKERS ?? 5),   // owner: five cases at once
  timeout: 300_000, expect: { timeout: 20_000 },                         // a probe waits on a real model turn
  retries: 0, reporter: [["list"], ["json", { outputFile: join(process.env.VP_EVID, "probes.json") }]],
  outputDir: join(process.env.VP_EVID, `artifacts-${process.env.VP_RUN_TAG ?? "x"}`),
  use: { baseURL: S.WEB_URL, headless: true, viewport: { width: 1440, height: 900 },
         screenshot: "only-on-failure", trace: "retain-on-failure" },
});
