import type { Activity } from "#shared/activity.ts";
import type { Language } from "@/i18n/index.ts";
import { duration } from "@/lib/time.ts";
import type { ShellAgent } from "@/shell/app-shell.tsx";
import { nameOf } from "./parts.tsx";

/** An agent that wrote less than this long ago is shown as active. */
const ACTIVE = 15 * 60_000;

/** The agents that wrote last, one line per session label. */
export function recentAgents(
  activity: readonly Activity[],
  now: number,
  language: Language,
): ShellAgent[] {
  const last = new Map<string, number>();
  for (const item of activity) {
    const name = nameOf(item.actor, item.actorLabel);
    if (!last.has(name)) last.set(name, now - Date.parse(item.at));
  }
  return [...last].slice(0, 4).map(([name, since]) => ({
    name,
    state: since < ACTIVE ? "live" : "off",
    since: duration(language, Math.max(since, 1_000)),
  }));
}
