/** Addresses typed or stored by people: what may become a link, and what is completed. */

/** The address when it can be a link (`http:`, `https:`, `mailto:`), otherwise null. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href.trim());
    // "https://nova.example@other.example" leads to the second one.
    if (url.username || url.password) return null;
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export type TypedAddress = { url: string } | { problem: "insecure" | "invalid" };

/** Completes an address typed without `https://`; refuses any other scheme and what is no address. */
export function completeAddress(typed: string): TypedAddress {
  const text = typed.trim();
  if (/^http:\/\//i.test(text)) return { problem: "insecure" };
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)?.[1]?.toLowerCase();
  if (scheme && scheme !== "https") return { problem: "invalid" };
  try {
    const url = new URL(scheme ? text : `https://${text}`);
    // A host has a dot ("nova.example") unless it is the local machine; "javascript:x" has none.
    if (!/\./.test(url.hostname) && url.hostname !== "localhost") return { problem: "invalid" };
    if (/\s/.test(text) || url.username || url.password) return { problem: "invalid" };
    return { url: url.href };
  } catch {
    return { problem: "invalid" };
  }
}

/** Where to go after signing in: a path of this application, never another site. */
export function safeNext(next: string | null): string {
  if (!next?.startsWith("/")) return "/";
  try {
    const url = new URL(next, "https://here.invalid");
    if (url.origin !== "https://here.invalid" || url.pathname.startsWith("//")) return "/";
    return /^\/(sign-in|enroll)\b/.test(url.pathname) ? "/" : url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
