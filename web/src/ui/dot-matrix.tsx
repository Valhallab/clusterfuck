import type { CSSProperties, ReactNode } from "react";
import { cx } from "./cx.ts";

export type DotColumn = {
  /** Filled dots, from the bottom (e.g. tickets closed that day). */
  solid: number;
  /** Hollow dots stacked above (e.g. tickets opened that day). */
  ring?: number;
};

export type DotMatrixProps = {
  columns: readonly DotColumn[];
  /** What the chart shows, in one sentence with its key figures: it is what a screen reader says. */
  summary: string;
  /** Dots per column. Taller columns are scaled down to fit. Default 12. */
  rows?: number;
  /** Index of the column drawn in the accent (default: the last one, "today"). -1 for none. */
  highlight?: number;
  /** Labels under the chart, spread from the first column to the last. */
  axis?: readonly ReactNode[];
  className?: string;
};

/** Heights in dots for one column, scaled when the tallest column exceeds `rows`. */
export function dotHeights(column: DotColumn, rows: number, tallest: number) {
  const scale = tallest > rows ? rows / tallest : 1;
  const fit = (n: number) => (n <= 0 ? 0 : Math.max(1, Math.round(n * scale)));
  const solid = Math.min(rows, fit(column.solid));
  return { solid, ring: Math.min(rows - solid, fit(column.ring ?? 0)) };
}

/** A dot-matrix chart: one column of dots per day. Pure CSS grid, no chart library. */
export function DotMatrix({
  columns,
  summary,
  rows = 12,
  highlight,
  axis,
  className,
}: DotMatrixProps) {
  const tallest = Math.max(0, ...columns.map((c) => c.solid + (c.ring ?? 0)));
  const lit = highlight ?? columns.length - 1;
  return (
    <div className={className}>
      <div
        role="img"
        aria-label={summary}
        className="dot-matrix"
        style={{ "--rows": rows } as CSSProperties}
      >
        {columns.map((column, c) => {
          const { solid, ring } = dotHeights(column, rows, tallest);
          return Array.from({ length: rows }, (_, r) => {
            const level = rows - r;
            const kind =
              level <= solid
                ? c === lit
                  ? "accent"
                  : "solid"
                : level <= solid + ring
                  ? "ring"
                  : "off";
            return (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed grid, cells never move
                key={`${c}-${r}`}
                className={cx("dot", kind !== "off" && `dot-${kind}`)}
              />
            );
          });
        })}
      </div>
      {axis && (
        <div aria-hidden className="mt-2 flex justify-between font-mono text-mono text-ink-3">
          {axis.map((tick, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered axis
              key={i}
            >
              {tick}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
