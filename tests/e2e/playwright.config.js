// Runs the real server (app.py) with a throwaway database, and a stand-in for Claude (claude.js). PYTHON picks the
// interpreter (it needs requirements.txt); PW_CHROMIUM_PATH uses a Chromium already on the machine.
// Two projects: Chromium, and WebKit as an iPhone. `npx playwright test --project=chromium` runs one of them.
import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.TZ = "Europe/London";          // the helpers work out plans too
const port = process.env.E2E_PORT || "8197";
const claude = String(Number(port) + 1);

export default defineConfig({
  testDir: ".",
  timeout: 45_000,
  workers: 1,                              // the server's settings are shared
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  metadata: { claude: `http://127.0.0.1:${claude}` },
  use: {
    baseURL: `http://localhost:${port}`,   // localhost is a secure context, so the service worker runs
    trace: "off", locale: "en-GB", timezoneId: "Europe/London", viewport: { width: 390, height: 844 },
  },
  projects: [
    { name: "chromium", use: { launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {} } },
    // No service worker here: Playwright's WebKit can neither go offline through one nor stub requests past it, so
    // reloading offline is only tested in Chromium.
    { name: "webkit", use: { ...devices["iPhone 14"], serviceWorkers: "block", locale: "en-GB", timezoneId: "Europe/London" } },
  ],
  webServer: [{
    command: `${process.env.PYTHON || "python3"} ../../app.py`,
    url: `http://localhost:${port}/health`,
    env: { PORT: port, SETUP_CODE: "e2e", DINNERTIME_DB: join(mkdtempSync(join(tmpdir(), "dinnertime-")), "e2e.db"), ANTHROPIC_API_KEY: "", ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude}`, NIMBLIST_URL: `http://127.0.0.1:${claude}`, NTFY_URL: `http://127.0.0.1:${claude}/ntfy` },
  }, { command: "node claude.js", url: `http://127.0.0.1:${claude}/seen`, env: { PORT: claude } }],
});
