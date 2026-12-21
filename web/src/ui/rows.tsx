import { cloneElement, type HTMLAttributes, type ReactElement, type ReactNode } from "react";
import type { Priority, TicketState } from "#shared/common.ts";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { PriorityGlyph, StateGlyph } from "./glyphs.tsx";
import { BotBadge, Chip, Tag } from "./marks.tsx";
import { Percent, TickBar } from "./tick-bar.tsx";

/** A dense list: rows separated by hairlines. */
export function Rows({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("@container flex flex-col", className)} {...rest} />;
}

/** Several lines on phones. */
const WRAP = "phone:flex-wrap phone:gap-y-1 phone:py-2.5";

export type RowProps = HTMLAttributes<HTMLElement> & {
  /** A link element (`<Link to="..." />`): it becomes the row, so the whole line is one target. */
  link?: ReactElement<{ className?: string }>;
  /** Phone layout: `stack` puts the title on its own line (default), `inline` keeps one line. */
  phone?: "stack" | "inline";
};

/** One line of a list. Compose it with `RowId`, `RowTitle`, `RowMeta`, `RowWhen` and any mark. */
export function Row({ link, phone = "stack", className, children, ...rest }: RowProps) {
  const classes = cx(
    "row flex min-h-10 items-center gap-2.5 px-2 py-1.5 text-inherit no-underline",
    phone === "stack" && `row-stack phone:px-1.5 ${WRAP}`,
    link && "row-link hit",
    className,
  );
  if (link)
    return cloneElement(link, { ...rest, className: cx(classes, link.props.className) }, children);
  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  );
}

/** Ticket identifier, in monospace. */
export function RowId({ children }: { children: ReactNode }) {
  return <span className="w-13.5 flex-none font-mono text-mono text-ink-3">{children}</span>;
}

/** The main text of a row; cut with an ellipsis on wide screens, wrapped on phones. */
export function RowTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "min-w-0 flex-1 truncate font-medium stacked:order-5 stacked:basis-full stacked:whitespace-normal",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Secondary text. Hidden on phones unless `keep`. */
export function RowMeta({ children, keep }: { children: ReactNode; keep?: boolean }) {
  return (
    <span className={cx("flex-none whitespace-nowrap text-xs text-ink-3", !keep && "phone:hidden")}>
      {children}
    </span>
  );
}

/** A date or a duration at the end of the row, in monospace. */
export function RowWhen({ children, auto }: { children: ReactNode; auto?: boolean }) {
  return (
    <span
      className={cx(
        "flex-none whitespace-nowrap text-right font-mono text-mono text-ink-3 stacked:ml-auto",
        !auto && "w-14.5",
      )}
    >
      {children}
    </span>
  );
}

/** Heading of a group of rows: a state glyph or any mark, a name and a count. */
export function GroupHeader({
  mark,
  count,
  level = 3,
  children,
}: {
  mark?: ReactNode;
  count?: ReactNode;
  /** Heading level: 2 when the list is the screen itself, 3 under a panel's title. */
  level?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = `h${level}` as const;
  return (
    <Heading className="flex items-center gap-2.25 px-2 pt-3.5 pb-1.5 font-semibold first:pt-0.5">
      {mark}
      {children}
      {count !== undefined && (
        <span className="font-mono text-mono font-normal text-ink-3">{count}</span>
      )}
    </Heading>
  );
}

export type TicketRowProps = {
  id: string;
  title: string;
  state: TicketState;
  priority: Priority;
  labels?: readonly { name: string; color?: string }[];
  /** Project name or any short context. */
  meta?: ReactNode;
  /** Who works on it: an `Avatar` or a `BotBadge`. */
  who?: ReactNode;
  when: ReactNode;
  /** The link element (`<Link to="..." />`); without it the row is not clickable. */
  link?: RowProps["link"];
};

/** A ticket in a list: priority, identifier, state, title, labels, context, assignee, date. */
export function TicketRow({
  id,
  title,
  state,
  priority,
  labels,
  meta,
  who,
  when,
  link,
}: TicketRowProps) {
  return (
    <Row link={link}>
      <PriorityGlyph priority={priority} />
      <RowId>{id}</RowId>
      <StateGlyph state={state} />
      <RowTitle>{title}</RowTitle>
      {labels?.map((l) => (
        <Tag key={l.name} color={l.color} className="phone:hidden">
          {l.name}
        </Tag>
      ))}
      {meta && <RowMeta>{meta}</RowMeta>}
      {who && <span className="contents phone:hidden">{who}</span>}
      <RowWhen>{when}</RowWhen>
    </Row>
  );
}

export type ProjectRowProps = {
  name: string;
  /** Spaces of the project ("NV, LAB"). */
  spaces?: ReactNode;
  /** Closed tickets over all of them ("10/11"). */
  count?: string;
  /** Progress, 0 to 100. */
  percent: number;
  link?: RowProps["link"];
};

/** A project and its progress as a tick bar. */
export function ProjectRow({ name, spaces, count, percent, link }: ProjectRowProps) {
  const t = useT();
  return (
    <Row
      link={link}
      phone="inline"
      className="narrow-row:flex-wrap narrow-row:gap-y-1 narrow-row:py-2.5"
    >
      <RowTitle className="narrow-row:basis-full">{name}</RowTitle>
      {spaces && <RowMeta>{spaces}</RowMeta>}
      {count && (
        <span className="w-11 flex-none text-right font-mono text-mono text-ink-3 narrow-row:order-1">
          {count}
        </span>
      )}
      <TickBar
        value={percent}
        label={t("project.progress", { name })}
        className="narrow-row:tick-bar-fill"
      />
      <span className="contents narrow-row:order-2 narrow-row:flex">
        <Percent value={percent} />
      </span>
    </Row>
  );
}

export type TokenRowProps = {
  name: string;
  /** Rights of the token ("read + write"). */
  scope: ReactNode;
  /** Spaces it reaches ("all spaces"). */
  spaces?: ReactNode;
  lastUsed: ReactNode;
  /** The action key (revoke). */
  action?: ReactNode;
};

/** An agent token: name, rights, reach, last use and its action. */
export function TokenRow({ name, scope, spaces, lastUsed, action }: TokenRowProps) {
  return (
    <Row phone="inline" className={WRAP}>
      <BotBadge />
      <RowTitle className="phone:basis-[calc(100%-140px)]">{name}</RowTitle>
      <Chip className="phone:order-2 phone:ml-8">{scope}</Chip>
      {spaces && <RowMeta>{spaces}</RowMeta>}
      <span className="phone:order-3 phone:ml-auto">
        <RowWhen auto>{lastUsed}</RowWhen>
      </span>
      {action && <span className="flex-none phone:order-1">{action}</span>}
    </Row>
  );
}
