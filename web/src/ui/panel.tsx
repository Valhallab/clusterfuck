import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx.ts";

/** A raised panel: the container of every block of a screen. */
export function Panel({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cx(
        "raised min-w-0 rounded-panel p-4.5 phone:rounded-panel-sm phone:p-3.5",
        className,
      )}
      {...rest}
    />
  );
}

export type PanelHeaderProps = {
  title: ReactNode;
  /** Right after the title (a count chip, for instance). */
  aside?: ReactNode;
  /** Pushed to the right: actions, a legend. */
  children?: ReactNode;
  className?: string;
};

export function PanelHeader({ title, aside, children, className }: PanelHeaderProps) {
  return (
    <header className={cx("mb-3.5 flex min-h-7 items-center gap-2.5", className)}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {aside}
      <span className="flex-1" />
      {children}
    </header>
  );
}

const GRID = {
  /** Wide panel and a side panel (overview, first row). */
  overview: "desk:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]",
  /** Two panels, the first a little wider (overview, second row). */
  two: "desk:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]",
  /** Document and a 300 px side column (ticket). */
  ticket: "desk:grid-cols-[minmax(0,1fr)_300px] desk:[&>aside]:self-start",
  /** Two equal columns (settings). */
  halves: "desk:grid-cols-2 desk:items-start",
} as const;

export type GridProps = HTMLAttributes<HTMLDivElement> & { layout: keyof typeof GRID };

/** The page grids of the mockups; one column on phones. */
export function Grid({ layout, className, ...rest }: GridProps) {
  return <div className={cx("grid grid-cols-1 gap-4", GRID[layout], className)} {...rest} />;
}
