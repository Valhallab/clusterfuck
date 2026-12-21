import { ChevronRight } from "lucide-react";
import { type FormEvent, Fragment, type ReactNode, useId } from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { Key } from "./key.tsx";

/** The properties of a ticket: one named line each. */
export function PropList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cx("grid grid-cols-1", className)}>{children}</dl>;
}

export type PropProps = {
  label: ReactNode;
  children: ReactNode;
  /** Monospace value on one line, cut with an ellipsis (a branch name, a date). */
  mono?: boolean;
  /** Greyed value ("None", "Nothing"). */
  empty?: boolean;
};

export function Prop({ label, children, mono, empty }: PropProps) {
  return (
    <div className="flex min-h-9.5 items-center gap-2.5 border-b border-line last:border-0">
      <dt className="w-23 flex-none text-ink-3">{label}</dt>
      <dd
        className={cx(
          "min-w-0 flex-1",
          mono ? "truncate font-mono text-mono" : "flex items-center gap-2 font-medium",
          empty && "font-normal text-ink-3",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

/** The activity of a ticket or of the agents: comments and one-line events. */
export function Activity({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("grid gap-3.5", className)}>{children}</div>;
}

/** A comment or a detailed event: who (an `Avatar` or `BotBadge`), their name, when, the text. */
export function ActivityEvent({
  who,
  name,
  when,
  children,
}: {
  who: ReactNode;
  name: ReactNode;
  when: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="grid grid-cols-[26px_minmax(0,1fr)] gap-2.5">
      <span className="justify-self-center">{who}</span>
      <div>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <b className="font-semibold">{name}</b>
          <span className="text-xs text-ink-3">{when}</span>
        </div>
        <div className="mt-0.75 max-w-[66ch] leading-normal text-ink-2">{children}</div>
      </div>
    </article>
  );
}

/** A one-line event (created, moved from one state to another). */
export function ActivityNote({ children }: { children: ReactNode }) {
  return (
    <p className="grid grid-cols-[26px_minmax(0,1fr)] items-center gap-2.5 text-sm text-ink-3">
      <span aria-hidden className="size-1.75 justify-self-center rounded-full bg-dot-off" />
      <span>{children}</span>
    </p>
  );
}

export type ReplyBoxProps = {
  /** The writer, an `Avatar`. */
  who?: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  /** Name of the field and its placeholder (default: "Write a comment"). */
  label?: string;
  submitLabel?: string;
  /** While the comment is being sent. */
  busy?: boolean;
  maxLength?: number;
  /** Start writing at once: the box was opened by a key. */
  autoFocus?: boolean;
};

/** The comment box under an activity: grows with the text, sends with the key or Ctrl+Enter. */
export function ReplyBox({
  who,
  value,
  onValueChange,
  onSubmit,
  label,
  submitLabel,
  busy,
  maxLength,
  autoFocus,
}: ReplyBoxProps) {
  const id = useId();
  const t = useT();
  const fieldLabel = label ?? t("comment.write");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() && !busy) onSubmit();
  };
  return (
    <form onSubmit={submit} className="field-box well flex items-end gap-2.5 rounded-card p-3">
      {who}
      <label htmlFor={id} className="sr-only">
        {fieldLabel}
      </label>
      <textarea
        id={id}
        rows={1}
        value={value}
        maxLength={maxLength}
        // biome-ignore lint/a11y/noAutofocus: only when a key has just opened the box
        autoFocus={autoFocus}
        placeholder={fieldLabel}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit(event);
        }}
        className="field-sizing-content max-h-60 min-h-6.5 min-w-0 flex-1 resize-none bg-transparent py-1 coarse:min-h-11 coarse:py-2.5 text-ink outline-none placeholder:text-ink-3"
      />
      <Key size="sm" type="submit" disabled={busy || !value.trim()}>
        {submitLabel ?? t("action.send")}
      </Key>
    </form>
  );
}

/** The path to the current screen. The last item is the current one. */
export function Crumbs({ items }: { items: readonly ReactNode[] }) {
  const t = useT();
  return (
    <nav
      aria-label={t("crumbs.label")}
      className="flex items-center gap-2 px-1 pt-2 pb-3.5 text-sm text-ink-3"
    >
      {items.map((item, i) => (
        <Fragment
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered path
          key={i}
        >
          {i > 0 && <ChevronRight aria-hidden />}
          <span aria-current={i === items.length - 1 ? "page" : undefined}>{item}</span>
        </Fragment>
      ))}
    </nav>
  );
}

/** Phone-only summary under a ticket title: small raised chips (state, priority, assignee). */
export function QuickChips({ children }: { children: ReactNode }) {
  return <div className="-mt-1 mb-3.5 flex flex-wrap gap-2 desk:hidden">{children}</div>;
}

export function QuickChip({ children }: { children: ReactNode }) {
  return (
    <span className="key-face inline-flex h-7 items-center gap-1.75 rounded-key-sm px-2.5 font-medium [&>svg.lucide]:size-3.5">
      {children}
    </span>
  );
}
