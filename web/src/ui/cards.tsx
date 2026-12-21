import { ChevronDown } from "lucide-react";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { Led, type LedState } from "./marks.tsx";

export type NeedCardProps = {
  /** Ticket identifier, or its link when the card holds keys. */
  id: ReactNode;
  /** A `Tag`, usually the label that asks for a decision. */
  tag?: ReactNode;
  when: ReactNode;
  title: ReactNode;
  /** A line of context, the keys that answer. */
  children?: ReactNode;
  /** A link element (`<Link to="..." />`): the whole card becomes the link. */
  link?: ReactElement<{ className?: string }>;
};

/** Something waiting for the owner: a slightly raised card in the "For you" panel. */
export function NeedCard({ id, tag, when, title, children, link }: NeedCardProps) {
  const classes =
    "grid gap-1 rounded-card bg-panel-2 px-3 py-2.75 text-inherit no-underline shadow-key";
  const body = (
    <>
      <span className="flex items-center gap-2 text-xs text-ink-3">
        <span className="font-mono text-mono">{id}</span>
        {tag}
        <span className="flex-1" />
        {when}
      </span>
      <b className="font-semibold">{title}</b>
      {children && <div className="text-sm text-ink-2">{children}</div>}
    </>
  );
  if (link)
    return cloneElement(link, { className: cx(classes, "pressable", link.props.className) }, body);
  return <div className={classes}>{body}</div>;
}

/** A stack of `NeedCard`s. */
export function NeedList({ children }: { children: ReactNode }) {
  return <div className="grid gap-2.25">{children}</div>;
}

/** A notice engraved in a panel: a status light, one or two sentences, an action. */
export function Strip({
  led = "work",
  action,
  children,
  className,
}: {
  led?: LedState;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "well flex items-center gap-3 rounded-card py-2.5 pr-2.5 pl-3 phone:flex-wrap",
        className,
      )}
    >
      <Led state={led} />
      <p className="flex-1 text-ink-2 phone:basis-[70%] [&>b]:font-semibold [&>b]:text-ink">
        {children}
      </p>
      {action}
    </div>
  );
}

export type FoldProps = {
  /** Icon before the title. */
  icon?: ReactNode;
  title: ReactNode;
  /** Short note at the end of the closed line ("42 lignes"). */
  note?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
};

/** A folded section engraved in a panel: one line that opens on its content. */
export function Fold({ icon, title, note, defaultOpen, children, className }: FoldProps) {
  return (
    <details className={cx("fold well rounded-card text-ink-2", className)} open={defaultOpen}>
      <summary className="hit flex min-h-10 list-none items-center gap-2.5 rounded-card px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        {icon}
        {title}
        <span className="flex-1" />
        {note && <span className="font-mono text-mono">{note}</span>}
        <ChevronDown aria-hidden className="fold-chevron" />
      </summary>
      <div className="border-t border-line px-3 py-3">{children}</div>
    </details>
  );
}
