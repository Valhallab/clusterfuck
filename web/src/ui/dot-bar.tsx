import type { CSSProperties } from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";

export type DotBarProps = {
  /** Progress, 0 to 100. */
  value: number;
  /** What progresses, for assistive technology ("Progress of Nova 1.0"). */
  label: string;
  /** Number of columns of dots. Default 45. */
  columns?: number;
  /** Stretch to the available width, with as many columns as fit. */
  fill?: boolean;
  className?: string;
};

/**
 * A progress bar made of dots, lit up to its value in the accent: faint at the start, its full
 * colour on the last lit column. Full only at 100 %, empty only at 0 %.
 */
export function DotBar({ value, label, columns = 45, fill, className }: DotBarProps) {
  const t = useT();
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  // The lit length, in whole columns.
  const lit =
    percent === 0
      ? "0px"
      : percent === 100
        ? "100%"
        : `clamp(var(--pitch), round(nearest, ${percent}%, var(--pitch)), 100% - var(--pitch))`;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={t.percent(percent)}
      className={cx("dot-bar", fill && "flex-1", className)}
      style={{ "--lit": lit, "--columns": columns } as CSSProperties}
    />
  );
}

/** The figure next to a bar of dots. */
export function Percent({ value }: { value: number }) {
  const t = useT();
  return (
    <span aria-hidden className="w-8.5 flex-none text-right font-mono text-mono text-ink-2">
      {t.percent(value)}
    </span>
  );
}
