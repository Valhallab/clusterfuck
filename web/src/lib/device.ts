/** The browser and system in a `User-Agent`, for the list of sessions and a new passkey's name. */
export function readAgent(agent: string): { browser: string | null; system: string | null } {
  const first = (table: readonly (readonly [RegExp, string])[]) =>
    table.find(([pattern]) => pattern.test(agent))?.[1] ?? null;
  return {
    // The order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
    browser: first([
      [/Edg(e|A|iOS)?\//, "Edge"],
      [/OPR\/|Opera/, "Opera"],
      [/Firefox\/|FxiOS\//, "Firefox"],
      [/Chrome\/|CriOS\/|Chromium\//, "Chrome"],
      [/Safari\//, "Safari"],
    ]),
    system: first([
      [/iPhone/, "iPhone"],
      [/iPad/, "iPad"],
      [/Android/, "Android"],
      [/Windows/, "Windows"],
      [/Mac OS X|Macintosh/, "Mac"],
      [/CrOS/, "ChromeOS"],
      [/Linux/, "Linux"],
    ]),
  };
}

/** "Chrome, Linux": the name of a session, and the first name of a passkey. */
export function deviceName(agent = navigator.userAgent): string | undefined {
  const { browser, system } = readAgent(agent);
  return [browser, system].filter(Boolean).join(", ") || undefined;
}
