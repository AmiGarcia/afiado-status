import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_ANNOUNCEMENT, buildStatus, isFresh, parseAnnouncement } from "./lib.mjs";
import { fromIssue } from "./announce.mjs";

const up = { ok: true, ms: 120, attempts: 1 };
const down = { ok: false, ms: 0, attempts: 3 };
const all = (p) => ({ health: p, ready: p, catalog: p, auth: p });
const custom = { ...DEFAULT_ANNOUNCEMENT, mode: "custom", title: { "pt-BR": "Aviso", en: "" }, message: { "pt-BR": "Texto", en: "" }, homeBanner: true, maintenance: ["club"] };

test("detects an outage, writes the automatic notice in both languages and recovers", () => {
  const broken = buildStatus({ probes: all(down), now: new Date("2026-01-01T00:00:00Z") });
  assert.equal(broken.overall, "outage");
  assert.equal(broken.notice.source, "auto");
  assert.ok(broken.notice.message["pt-BR"] && broken.notice.message.en);
  const back = buildStatus({ probes: all(up), previous: broken, now: new Date("2026-01-01T00:05:00Z") });
  assert.equal(back.overall, "operational");
  assert.equal(back.notice, null);
  assert.equal(back.services.game.since, "2026-01-01T00:05:00.000Z");
});

test("a retry or a slow answer is instability; an unconfigured target is unknown", () => {
  assert.equal(buildStatus({ probes: { ...all(up), health: { ok: true, ms: 9000, attempts: 1 } } }).services.game.status, "degraded");
  assert.equal(buildStatus({ probes: { ...all(up), auth: null } }).services.account.status, "unknown");
  assert.equal(buildStatus({ probes: { ...all(up), ready: down } }).overall, "degraded");
});

test("a custom announcement replaces the automatic one until it expires", () => {
  const live = buildStatus({ probes: all(up), announcement: { ...custom, expiresAt: "2026-01-02T00:00:00Z" }, now: new Date("2026-01-01T00:00:00Z") });
  assert.equal(live.services.club.status, "maintenance");
  assert.equal(live.overall, "maintenance");
  assert.equal(live.notice.message.en, "Texto");
  const expired = buildStatus({ probes: all(up), announcement: { ...custom, expiresAt: "2026-01-02T00:00:00Z" }, now: new Date("2026-01-03T00:00:00Z") });
  assert.equal(expired.overall, "operational");
  assert.equal(expired.notice, null);
});

test("announcements are validated, trimmed and parsed from the issue body", () => {
  assert.throws(() => parseAnnouncement({ schema: 1, mode: "custom" }), /pt-BR/);
  assert.throws(() => parseAnnouncement({ schema: 1, mode: "auto", maintenance: ["x"] }), /maintenance/);
  assert.throws(() => fromIssue("$(rm -rf /)"));
  const parsed = fromIssue("texto\n```json\n" + JSON.stringify({ ...custom, title: { "pt-BR": "a".repeat(200) } }) + "\n```");
  assert.equal(parsed.title["pt-BR"].length, 80);
  assert.ok(parsed.updatedAt);
});

test("a publication of a few minutes ago is not redone; an old or missing one is", () => {
  const now = Date.parse("2026-01-01T00:10:00Z");
  assert.equal(isFresh({ generatedAt: "2026-01-01T00:08:00Z" }, now), true);
  assert.equal(isFresh({ generatedAt: "2026-01-01T00:05:00Z" }, now), false);
  assert.equal(isFresh({ generatedAt: "2026-01-01T01:00:00Z" }, now), false);
  assert.equal(isFresh(null, now), false);
});
