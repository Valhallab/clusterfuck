import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { Led, type LedState } from "./marks.tsx";

export type FigureProps = {
  /** The number shown. */
  value: number | string;
  /** What the number is, for assistive technology ("Closed tickets"). */
  label: string;
  /** One line under the number. */
  caption?: ReactNode;
  className?: string;
};

/** One key number in large type, with a line that puts it in context. */
export function Figure({ value, label, caption, className }: FigureProps) {
  const t = useT();
  return (
    <div className={cx("min-w-37.5 narrow-chart:min-w-0 narrow-chart:flex-1", className)}>
      <p className="text-figure leading-none font-medium tracking-tight proportional-nums">
        <span className="sr-only">{t("label.before", { label })}</span>
        {value}
      </p>
      {caption && <p className="mt-2 text-sm text-ink-3">{caption}</p>}
    </div>
  );
}

/** A short list of named figures, one per line. */
export function Facts({
  items,
  className,
}: {
  items: readonly { label: ReactNode; value: ReactNode }[];
  className?: string;
}) {
  return (
    <dl
      className={cx(
        "grid min-w-37.5 flex-none content-center narrow-chart:min-w-0 narrow-chart:flex-1",
        className,
      )}
    >
      {items.map((item, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered list of figures
          key={i}
          className="flex justify-between gap-4.5 border-b border-line py-1.75 text-ink-2 last:border-0"
        >
          <dt>{item.label}</dt>
          <dd className="font-mono text-mono text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export type LegendItem = { label: ReactNode; mark: "solid" | "ring" | LedState };

/** The key of a chart or a panel: small marks and their names. */
export function Legend({ items, className }: { items: readonly LegendItem[]; className?: string }) {
  return (
    <span className={cx("flex items-center gap-3.5 text-xs text-ink-3", className)}>
      {items.map((item, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered legend
          key={i}
          className="inline-flex items-center gap-1.5"
        >
          {item.mark === "solid" && (
            <span aria-hidden className="size-1.75 rounded-full bg-dot-on" />
          )}
          {item.mark === "ring" && <span aria-hidden className="dot-ring size-1.75 rounded-full" />}
          {item.mark !== "solid" && item.mark !== "ring" && <Led state={item.mark} />}
          {item.label}
        </span>
      ))}
    </span>
  );
}

/**
 * The display, its figures and a chart side by side; they stack on phones.
 * `display` is a `Figure`, `facts` a `Facts`, the children the chart.
 */
export function Readout({
  display,
  facts,
  children,
}: {
  display: ReactNode;
  facts?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="@container">
      <div className="flex items-stretch gap-5.5 narrow-chart:flex-wrap narrow-chart:gap-3.5">
        <div className="grid flex-none gap-3 narrow-chart:basis-full narrow-chart:grid-cols-2 narrow-chart:items-center">
          {display}
          {facts}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-end narrow-chart:basis-full">
          {children}
        </div>
      </div>
    </div>
  );
}
