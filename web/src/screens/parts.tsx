/** Small pieces several screens share. */
import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, Fragment, lazy, type ReactNode, Suspense, useEffect } from "react";
import type { ActorRef, TicketState } from "#shared/common.ts";
import type { Progress, ProjectState } from "#shared/projects.ts";
import type { Space } from "#shared/spaces.ts";
import { type Language, useT } from "@/i18n/index.ts";
import { ApiError } from "@/lib/api.ts";
import { errorText } from "@/lib/errors.ts";
import type { MarkdownProps } from "@/lib/markdown.tsx";
import { spacesQuery } from "@/lib/query.ts";
import { ago, compact, fullDay, fullMoment, useNow } from "@/lib/time.ts";
import { Avatar, BotBadge, cx, Empty, Key, Panel, Prose } from "@/ui/index.ts";
import { NotFound } from "./not-found.tsx";

/** Name of the screen in the browser's tab and history. */
export function useTitle(title: string | undefined): void {
  const t = useT();
  useEffect(() => {
    document.title = title ? `${title} · ${t("app.name")}` : t("app.name");
  }, [title, t]);
}

/** The place of a panel being read for the first time. Later reads keep the values on screen. */
export function Waiting({ className }: { className?: string }) {
  const t = useT();
  return (
    <Panel aria-busy className={cx("min-h-60", className)}>
      <span role="status" className="sr-only">
        {t("screen.loading")}
      </span>
    </Panel>
  );
}

/** A first read that failed: what happened, and another try. */
export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  if (error instanceof ApiError && error.code === "not_found") return <NotFound />;
  return (
    <Panel role="alert">
      <Empty title={t("screen.problem")} action={<Key onClick={retry}>{t("action.retry")}</Key>}>
        {errorText(t, error)}
      </Empty>
    </Panel>
  );
}

type Read = {
  data: unknown;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
};
/** In place of a screen or a panel whose first read is not there: being made, or failed. */
export const Unread = ({ query, className }: { query: Read; className?: string }) =>
  query.isError && !query.data ? (
    <Problem error={query.error} retry={() => void query.refetch()} />
  ) : (
    <Waiting className={className} />
  );

/** The whole page when the session itself could not be read. */
export const SessionProblem = ({ session }: { session: Read }) => (
  <main className="mx-auto grid min-h-dvh max-w-120 content-center p-4">
    <Problem error={session.error} retry={() => void session.refetch()} />
  </main>
);

/** The key that reads the next page of a list; nothing on the last one. */
export function MoreKey({
  query,
  label,
  className,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
  label: string;
  className?: string;
}) {
  if (!query.hasNextPage) return null;
  return (
    <div className={className}>
      <Key size="sm" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
        {label}
      </Key>
    </div>
  );
}

/** Progress of a project or a milestone, 0 to 100. */
export const percent = ({ progress }: { progress: Progress }) =>
  progress.total === 0 ? 0 : (100 * progress.done) / progress.total;

/** A project's state drawn with the mark tickets use for the same idea. */
export const PROJECT_MARK: Record<ProjectState, TicketState> = {
  in_progress: "in_progress",
  planned: "todo",
  completed: "done",
  canceled: "canceled",
};

/** Who did it: the session's label when the agent gave one, otherwise the actor's name. */
export const nameOf = (actor: ActorRef, label: string | null) => label ?? actor.name;

/** "Camille R." gives "CR", "Nova" gives "NO". */
export function initials(name: string): string {
  const words = name.split(/[\s._-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.map((word) => word[0]) : [...(words[0] ?? "?")];
  return letters.slice(0, 2).join("").toUpperCase();
}

/** The mark of an actor; `named` when their name is not written next to it. */
export function Who({ actor, named }: { actor: ActorRef; named?: boolean }) {
  return actor.kind === "agent" ? (
    <BotBadge label={named ? actor.name : undefined} />
  ) : (
    <Avatar initials={initials(actor.name)} label={named ? actor.name : undefined} />
  );
}

const read = {
  ago,
  compact,
  day: fullDay,
} satisfies Record<string, (language: Language, iso: string, now: number) => string>;

/** A date in short, in full on hover; it follows the clock. */
export function When({ at, as = "ago" }: { at: string; as?: keyof typeof read }) {
  const t = useT();
  const now = useNow();
  return (
    <time dateTime={at} title={fullMoment(t.language, at)}>
      {read[as](t.language, at, now)}
    </time>
  );
}

/** A dictionary text whose `{names}` are replaced by elements. */
export function rich(text: string, nodes: Readonly<Record<string, ReactNode>>): ReactNode {
  return text.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed sentence
      <Fragment key={i}>{name && name in nodes ? nodes[name] : part}</Fragment>
    );
  });
}

export const loadMarkdown = () => import("@/lib/markdown.tsx");
const LazyMarkdown = lazy(loadMarkdown);
// Outside the component: the same list is given back until the spaces change.
const keysOf = (spaces: Space[]) => spaces.map((space) => space.key);
function WithSpaces(props: MarkdownProps) {
  const { data } = useQuery({ ...spacesQuery, select: keysOf });
  return <LazyMarkdown {...props} spaces={data} />;
}

/** A Markdown text. The renderer loads on demand; until then the text is shown as written. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <Suspense fallback={<Prose className={cx("whitespace-pre-line", className)}>{text}</Prose>}>
      <WithSpaces text={text} className={className} />
    </Suspense>
  );
}

/** The name of a ticket or a project in the middle of a text. */
export const Mono = ({ className, ...rest }: ComponentProps<"span">) => (
  <span className={cx("font-mono text-mono", className)} {...rest} />
);
