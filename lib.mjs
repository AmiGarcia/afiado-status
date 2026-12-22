// AFIADO status monitor: pure logic (no I/O). This folder is the source of the PUBLIC repository `afiado-status`;
// it must never contain private code, hosts or credentials (targets arrive as repository secrets).

export const SERVICES = ["game", "matchmaking", "account", "catalog", "club"];
export const SLOW_MS = 4000;
export const LIMITS = { title: 80, message: 500 };
/** Two timers (GitHub schedule and the contingency trigger) may fire close together: a publication newer than this is not redone. */
export const FRESH_MS = 4 * 60_000;

export const isFresh = (previous, now = Date.now()) => {
  const age = now - Date.parse(previous?.generatedAt ?? "");
  return age >= 0 && age < FRESH_MS;
};

const ISO = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));

/** `probe` = { ok, ms, attempts }. A retry that was needed, or a slow answer, is instability; no success at all is down. */
export function classify(probe) {
  if (!probe) return "unknown";
  if (!probe.ok) return "down";
  return probe.attempts > 1 || probe.ms > SLOW_MS ? "degraded" : "operational";
}

const worst = (...states) => ["down", "unknown", "degraded", "operational"].find((s) => states.includes(s)) ?? "unknown";

/** Each player-facing service from the few things that can be probed without credentials. */
export function serviceStates(probes) {
  const game = classify(probes.health);
  const ready = classify(probes.ready);
  const account = classify(probes.auth);
  return {
    game,
    matchmaking: worst(game, ready),
    account,
    catalog: worst(ready, classify(probes.catalog)),
    club: worst(ready, account),
  };
}

export function overallOf(states) {
  const values = Object.values(states);
  if (states.game === "down" || values.every((v) => v === "down")) return "outage";
  if (values.some((v) => v === "down" || v === "degraded" || v === "unknown")) return "degraded";
  if (values.some((v) => v === "maintenance")) return "maintenance";
  return "operational";
}

const AUTO = {
  outage: {
    title: { "pt-BR": "Serviço indisponível", en: "Service unavailable" },
    message: {
      "pt-BR": "O AFIADO está indisponível no momento. Estamos trabalhando para restabelecer os serviços. Agradecemos a compreensão!",
      en: "AFIADO is unavailable right now. We are working to bring it back. Thank you for your patience!",
    },
  },
  degraded: {
    title: { "pt-BR": "Instabilidade temporária", en: "Temporary instability" },
    message: {
      "pt-BR": "Estamos enfrentando uma instabilidade temporária. Estamos trabalhando para restabelecer os serviços. Agradecemos a compreensão!",
      en: "We are facing a temporary instability and are working to restore the services. Thank you for your patience!",
    },
  },
  maintenance: {
    title: { "pt-BR": "Manutenção em andamento", en: "Maintenance in progress" },
    message: {
      "pt-BR": "Alguns serviços estão em manutenção e voltam em breve.",
      en: "Some services are under maintenance and will be back soon.",
    },
  },
};

export const DEFAULT_ANNOUNCEMENT = {
  schema: 1,
  mode: "auto",
  title: { "pt-BR": "", en: "" },
  message: { "pt-BR": "", en: "" },
  homeBanner: false,
  autoHomeBanner: true,
  maintenance: [],
  expiresAt: null,
  updatedAt: null,
};

const text = (value, max) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const pair = (value, max) => ({ "pt-BR": text(value?.["pt-BR"], max), en: text(value?.en, max) });

/** Strict reading of an announcement written by a person (Studio issue or a hand edit). Throws with a readable reason. */
export function parseAnnouncement(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("announcement must be a JSON object");
  if (input.schema !== 1) throw new Error("schema must be 1");
  if (input.mode !== "auto" && input.mode !== "custom") throw new Error('mode must be "auto" or "custom"');
  const maintenance = input.maintenance ?? [];
  if (!Array.isArray(maintenance) || maintenance.some((id) => !SERVICES.includes(id))) throw new Error(`maintenance must list only ${SERVICES.join(", ")}`);
  if (input.expiresAt != null && !ISO(input.expiresAt)) throw new Error("expiresAt must be an ISO date or null");
  const title = pair(input.title, LIMITS.title);
  const message = pair(input.message, LIMITS.message);
  if (input.mode === "custom" && (!title["pt-BR"] || !message["pt-BR"])) throw new Error("a custom announcement needs a pt-BR title and message");
  return {
    schema: 1,
    mode: input.mode,
    title,
    message,
    homeBanner: input.homeBanner === true,
    autoHomeBanner: input.autoHomeBanner !== false,
    maintenance: [...new Set(maintenance)],
    expiresAt: input.expiresAt ?? null,
    updatedAt: ISO(input.updatedAt) ? input.updatedAt : null,
  };
}

/** The public document the app reads. `previous` keeps the moment each service entered its current state. */
export function buildStatus({ probes, announcement = DEFAULT_ANNOUNCEMENT, previous = null, now = new Date() }) {
  const at = now.toISOString();
  const custom = announcement.mode === "custom" && !(announcement.expiresAt && Date.parse(announcement.expiresAt) <= now.getTime());
  // Maintenance declared with a custom announcement ends with it (expiry or closing).
  const states = serviceStates(probes);
  if (custom) for (const id of announcement.maintenance) states[id] = "maintenance";
  const overall = overallOf(states);
  const services = Object.fromEntries(SERVICES.map((id) => {
    const before = previous?.services?.[id];
    return [id, { status: states[id], since: before?.status === states[id] && ISO(before.since) ? before.since : at }];
  }));
  let notice = null;
  if (custom) {
    notice = {
      source: "custom",
      title: { "pt-BR": announcement.title["pt-BR"], en: announcement.title.en || announcement.title["pt-BR"] },
      message: { "pt-BR": announcement.message["pt-BR"], en: announcement.message.en || announcement.message["pt-BR"] },
      homeBanner: announcement.homeBanner,
      expiresAt: announcement.expiresAt,
    };
  } else if (overall !== "operational") {
    notice = { source: "auto", ...AUTO[overall], homeBanner: announcement.autoHomeBanner !== false, expiresAt: null };
  }
  return { schema: 1, generatedAt: at, overall, services, notice };
}
