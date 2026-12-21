import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";

export type TickBarProps = {
  /** Progress, 0 to 100. */
  value: number;
  /** What progresses, for assistive technology ("Progress of Nova 1.0"). */
  label: string;
  /** Number of ticks. Default 36. */
  ticks?: number;
  /** Stretch to the available width (project rows on phones do it by themselves). */
  fill?: boolean;
  className?: string;
};

/** A progress bar made of graduations. */
export function TickBar({ value, label, ticks = 36, fill, className }: TickBarProps) {
  const t = useT();
  const percent = Math.min(100, Math.max(0, Math.round(value)));
  const lit = Math.round((ticks * percent) / 100);
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={t.percent(percent)}
      className={cx("flex items-center gap-0.5", fill ? "tick-bar-fill" : "flex-none", className)}
    >
      {Array.from({ length: ticks }, (_, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of ticks
          key={i}
          className={cx("h-3.5 w-0.75 rounded-[1px]", i < lit ? "bg-dot-on" : "bg-dot-off")}
        />
      ))}
    </span>
  );
}

/** The figure next to a tick bar. */
export function Percent({ value }: { value: number }) {
  const t = useT();
  return (
    <span aria-hidden className="w-8.5 flex-none text-right font-mono text-mono text-ink-2">
      {t.percent(value)}
    </span>
  );
}
