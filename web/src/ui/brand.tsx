import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";

// The mark: a 3 x 3 matrix, one dot in the accent.
const DOTS = ["on", "off", "on", "off", "accent", "on", "on", "on", "off"] as const;
const DOT = { on: "bg-dot-on", off: "bg-dot-off", accent: "dot-accent bg-accent" } as const;

export function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "well grid size-7.5 flex-none grid-cols-[repeat(3,4px)] place-content-center gap-0.75 rounded-[9px]",
        className,
      )}
    >
      {DOTS.map((kind, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed mark
          key={i}
          className={cx("size-1 rounded-full", DOT[kind])}
        />
      ))}
    </span>
  );
}

/** The mark, the product name and, under it, the name of the organisation when given. */
export function Brand({ organisation }: { organisation?: string }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2.5 px-1 py-0.5">
      <Logo />
      <div>
        <b className="block text-lg leading-tight font-semibold">{t("app.name")}</b>
        {organisation && <small className="text-2xs text-ink-3">{organisation}</small>}
      </div>
    </div>
  );
}
