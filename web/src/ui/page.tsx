import type { HTMLAttributes, ReactNode } from "react";
import { ThemeSwitch } from "./appearance-settings.tsx";
import { Brand } from "./brand.tsx";
import { cx } from "./cx.ts";
import { Panel } from "./panel.tsx";

export type PageHeadProps = {
  title: ReactNode;
  /** One line under the title. */
  subtitle?: ReactNode;
  /** Controls on the right (a `Segmented`, the main key). They go under the title on phones. */
  children?: ReactNode;
};

/** The heading of a screen. */
export function PageHead({ title, subtitle, children }: PageHeadProps) {
  return (
    <header className="flex flex-wrap items-end gap-3.5 px-1 pt-1.5 pb-4.5 phone:gap-2.5 phone:px-0.5 phone:pt-2.5 phone:pb-3.5">
      <div className="phone:w-full">
        <h1 className="text-4xl leading-[1.1] font-medium tracking-[-0.02em] phone:text-3xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1.25 text-sm text-ink-3">{subtitle}</p>}
      </div>
      <span className="flex-1 phone:hidden" />
      {children}
    </header>
  );
}

/** The filter bar above a list: a `SearchField` first, then small keys. */
export function Toolbar({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "mb-3 flex flex-wrap items-center gap-2 [&>.field-box]:max-w-80 [&>.field-box]:min-w-45 [&>.field-box]:flex-1 phone:[&>.field-box]:-order-1 phone:[&>.field-box]:max-w-none phone:[&>.field-box]:basis-full",
        className,
      )}
      {...rest}
    />
  );
}

/**
 * The bar of what is selected in a list: it stays at the bottom of the screen, beside the menu
 * and above the tab bar on phones, and the messages stand above it. Put it outside the list.
 */
export function SelectionBar({ children, ...rest }: { children: ReactNode; "aria-label": string }) {
  return (
    <div className="selection-bar pointer-events-none fixed right-0 bottom-5 left-(--side) z-30 flex justify-center px-3 phone:left-0 phone:bottom-[calc(84px+env(safe-area-inset-bottom))]">
      <div
        role="toolbar"
        className="pointer-events-auto flex items-center gap-2 rounded-panel-sm bg-panel p-1.5 pl-3.5 shadow-float"
        {...rest}
      >
        {children}
      </div>
    </div>
  );
}

/** What a list or a screen shows when it has nothing: a sentence, and what to do next. */
export function Empty({
  title,
  children,
  action,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-1.5 px-4 py-10 text-center">
      <b className="font-semibold">{title}</b>
      {children && <p className="max-w-[46ch] text-ink-3">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** The sign-in layout: one panel in the middle of the screen, under the brand and the theme keys. */
export function Gate({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="relative grid min-h-dvh place-items-center px-4 py-6">
      <Panel className="w-full max-w-95 p-6.5 phone:p-6.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
          <Brand />
          <ThemeSwitch />
        </div>
        <h1 className="mt-4.5 mb-1 text-2xl font-medium tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="mb-4.5 text-ink-3">{subtitle}</p>}
        {children}
      </Panel>
    </main>
  );
}

/**
 * What lives behind a `Gate`: the dots of the mark as far as the screen goes, a few of them lit by
 * lights that drift under them. Put it once per screen, before its steps: inside a step it would
 * start again at every change.
 */
export function GateDots() {
  return (
    // Left out of the pictures the glass takes of the page (`data-glass-skip`): they would lay it
    // over the panel, without the sheet that covers its lights.
    <div aria-hidden data-glass-skip="" className="gate-dots">
      <i />
      <i />
      <i />
    </div>
  );
}

/** A hairline with a word in the middle ("ou"). */
export function Divider({ children }: { children?: ReactNode }) {
  return (
    <div className="my-3 flex items-center gap-2.5 text-xs text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
      {children}
    </div>
  );
}
