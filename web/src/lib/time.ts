/** Dates and durations, written the way of the interface language. */
import { useSyncExternalStore } from "react";
import type { Language } from "@/i18n/index.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Building a formatter is slow; a list formats hundreds of dates.
const formatters = new Map<string, unknown>();
function kept<Formatter>(key: string, build: () => Formatter): Formatter {
  if (!formatters.has(key)) formatters.set(key, build());
  return formatters.get(key) as Formatter;
}
const format = (language: Language, options: Intl.DateTimeFormatOptions, at: Date): string =>
  kept(
    language + JSON.stringify(options),
    // English dates follow the day-month order and the 24 h clock, like the French ones.
    () => new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, options),
  ).format(at);

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** "1 Dec", with the year when it is not the current one. */
export function shortDay(language: Language, iso: string, now: number): string {
  // A calendar day ("2026-12-21") is that day here, not midnight UTC.
  const at = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const };
  return format(language, { day: "numeric", month: "short", ...year }, at);
}

/** "1 Dec 2026". */
export const fullDay = (language: Language, iso: string) =>
  format(
    language,
    { day: "numeric", month: "short", year: "numeric" },
    new Date(iso.length === 10 ? `${iso}T00:00` : iso),
  );

/** "1 Dec 2026, 14:32", for tooltips and logs. */
export const fullMoment = (language: Language, iso: string) =>
  format(
    language,
    { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
    new Date(iso),
  );

/** The narrow date of a list: the time today, "1 Dec" this year, "Nov 25" before. */
export function compact(language: Language, iso: string, now: number): string {
  const at = new Date(iso);
  if (startOfDay(at.getTime()) === startOfDay(now))
    return format(language, { hour: "2-digit", minute: "2-digit" }, at);
  if (at.getFullYear() === new Date(now).getFullYear())
    return format(language, { day: "numeric", month: "short" }, at);
  return format(language, { month: "short", year: "2-digit" }, at);
}

/** "2 min ago", "3 hr ago", "yesterday", then the date. */
export function ago(language: Language, iso: string, now: number): string {
  const past = Math.max(0, now - Date.parse(iso));
  const relative = kept(
    `ago ${language}`,
    () => new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" }),
  );
  if (past < MINUTE) return relative.format(0, "second");
  if (past < HOUR) return relative.format(-Math.floor(past / MINUTE), "minute");
  if (startOfDay(Date.parse(iso)) === startOfDay(now) || past < 6 * HOUR)
    return relative.format(-Math.floor(past / HOUR), "hour");
  if (startOfDay(Date.parse(iso)) === startOfDay(startOfDay(now) - HOUR))
    return relative.format(-1, "day");
  return shortDay(language, iso, now);
}

/** A bare duration: "38 min", "3 h", "2 j". */
export function duration(language: Language, ms: number): string {
  const [value, unit] =
    ms < MINUTE
      ? [Math.max(1, Math.ceil(ms / 1000)), "second"]
      : ms < HOUR
        ? [Math.floor(ms / MINUTE), "minute"]
        : ms < DAY
          ? [Math.floor(ms / HOUR), "hour"]
          : [Math.floor(ms / DAY), "day"];
  return kept(
    `${unit} ${language}`,
    () =>
      new Intl.NumberFormat(language, {
        style: "unit",
        unit: unit as string,
        unitDisplay: "short",
      }),
  ).format(value as number);
}

/** "Monday 21 December, 14:32", for the heading of the overview. */
export function longMoment(language: Language, now: number): string {
  const text = format(
    language,
    { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
    new Date(now),
  ).replace(/ (à|at) /, ", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const weekday = (language: Language, day: string) =>
  format(language, { weekday: "short" }, new Date(`${day}T00:00`));

// One clock for the page: relative dates move together, once every half minute.
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const each of listeners) each();
    }, 30_000);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) clearInterval(timer);
  };
}
/** The current time, refreshed every half minute. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );
}
