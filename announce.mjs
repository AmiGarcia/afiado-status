// Reads the announcement from an issue opened by the repository owner and writes announcement.json.
// The issue text is DATA: it is parsed as JSON and validated, never executed or interpolated into a shell.
import { readFileSync, writeFileSync } from "node:fs";
import { parseAnnouncement } from "./lib.mjs";

export function fromIssue(body, now = new Date()) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(body ?? "");
  const raw = (fenced ? fenced[1] : body ?? "").trim();
  return { ...parseAnnouncement(JSON.parse(raw)), updatedAt: now.toISOString() };
}

if (process.argv[1]?.endsWith("announce.mjs")) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  if (event.issue?.user?.login !== event.repository?.owner?.login) {
    console.error("::error::only the repository owner publishes announcements");
    process.exit(1);
  }
  writeFileSync("announcement.json", `${JSON.stringify(fromIssue(event.issue.body), null, 2)}\n`);
}
