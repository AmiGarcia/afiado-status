// Probes the services and writes status.json. Targets come from repository secrets and are never printed.
import { readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_ANNOUNCEMENT, buildStatus, isFresh, parseAnnouncement } from "./lib.mjs";

const ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;
const RETRY_MS = Number(process.env.RETRY_MS ?? 8_000);

const base = (value) => (value ?? "").trim().replace(/\/+$/, "");

async function probe(url, accept) {
  if (!url) return null; // target not configured: "unknown", never a guessed "operational"
  for (let attempts = 1; attempts <= ATTEMPTS; attempts += 1) {
    const started = Date.now();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual", headers: { "user-agent": "afiado-status-monitor" } });
      await response.arrayBuffer().catch(() => undefined);
      if (accept(response.status)) return { ok: true, ms: Date.now() - started, attempts };
    } catch {
      // unreachable or timed out: try again
    }
    if (attempts < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  return { ok: false, ms: 0, attempts: ATTEMPTS };
}

export async function collect(env) {
  const api = base(env.STATUS_API_URL);
  const supabase = base(env.STATUS_AUTH_URL);
  const ok = (status) => status === 200;
  // Routes that require a session answer 401/403 when they are up.
  const answers = (status) => status === 200 || status === 401 || status === 403;
  const [health, ready, catalog, auth] = await Promise.all([
    probe(api && `${api}/health`, ok),
    probe(api && `${api}/health/ready`, ok),
    probe(api && `${api}/v1/categories`, answers),
    probe(supabase && `${supabase}/auth/v1/health`, answers),
  ]);
  return { health, ready, catalog, auth };
}

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

if (process.argv[1]?.endsWith("monitor.mjs")) {
  const [announcementPath = "announcement.json", outputPath = "status.json"] = process.argv.slice(2);
  const previous = readJson(outputPath);
  // Timed runs only: a hand edit or an announcement always publishes.
  if (process.env.SKIP_IF_FRESH === "true" && isFresh(previous)) {
    console.log(`skipped: published at ${previous.generatedAt}`);
    process.exit(3);
  }
  let announcement = DEFAULT_ANNOUNCEMENT;
  const written = readJson(announcementPath);
  try {
    if (written) announcement = parseAnnouncement(written);
  } catch (error) {
    console.log(`::warning::announcement.json ignored: ${error.message}`);
  }
  const status = buildStatus({ probes: await collect(process.env), announcement, previous });
  writeFileSync(outputPath, `${JSON.stringify(status, null, 2)}\n`);
  console.log(`overall=${status.overall} ${Object.entries(status.services).map(([id, s]) => `${id}=${s.status}`).join(" ")}`);
}
