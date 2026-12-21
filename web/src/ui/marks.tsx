import { Bot } from "lucide-react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx.ts";

/** A mark with a name is an image for assistive technology; without one it is decoration. */
const named = (label?: string) =>
  label ? { role: "img", "aria-label": label } : { "aria-hidden": true };

/** A label: a small coloured square and its name. `color` is the label's own colour (`#RRGGBB`). */
export function Tag({
  color,
  children,
  className,
}: {
  color?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.25 whitespace-nowrap text-xs text-ink-2",
        className,
      )}
    >
      <span
        aria-hidden
        className="size-1.5 rounded-xs bg-(--tag-color,var(--ink-3))"
        style={color ? ({ "--tag-color": color } as CSSProperties) : undefined}
      />
      {children}
    </span>
  );
}

/** A small engraved chip in monospace: a count, a token scope. */
export function Chip({ className, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cx(
        "well rounded-chip px-1.5 py-0.5 font-mono text-mono whitespace-nowrap text-ink-2",
        className,
      )}
      {...rest}
    />
  );
}

/** A count at the end of a navigation entry; `hot` puts it on the accent. */
export function Count({ hot, children }: { hot?: boolean; children: ReactNode }) {
  return (
    <span
      className={cx(
        "ml-auto font-mono text-mono",
        hot ? "rounded-hot bg-accent px-1.5 py-px text-accent-ink shadow-hot" : "text-ink-3",
      )}
    >
      {children}
    </span>
  );
}

export type LedState = "off" | "live" | "work";
const LED: Record<LedState, string> = {
  off: "bg-dot-off shadow-led",
  live: "led-live bg-st-done",
  work: "led-work bg-st-progress",
};

/** A status light: off, live (green) or working (amber). Give `label` when no text says it. */
export function Led({
  state = "off",
  label,
  className,
}: {
  state?: LedState;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cx("size-1.75 flex-none rounded-full", LED[state], className)}
      data-state={state}
      {...named(label)}
    />
  );
}

/** A person, as initials in an engraved disc. */
export function Avatar({
  initials,
  label,
  className,
}: {
  initials: string;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "well grid size-6.5 flex-none place-items-center rounded-full text-[0.65625rem] font-semibold text-ink-2",
        className,
      )}
      {...named(label)}
    >
      {initials}
    </span>
  );
}

/** An agent, as a small raised key with a robot. */
export function BotBadge({ label, className }: { label?: string; className?: string }) {
  return (
    <span
      className={cx(
        "key-face grid size-5.5 flex-none place-items-center rounded-hot text-ink-2 [&>svg]:size-3.25",
        className,
      )}
      {...named(label)}
    >
      <Bot aria-hidden />
    </span>
  );
}

/** A keyboard key. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="key-face rounded-chip px-1.25 py-0.5 font-mono text-mono font-normal text-ink-2">
      {children}
    </kbd>
  );
}
