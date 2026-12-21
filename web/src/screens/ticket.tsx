import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Bot,
  CornerDownRight,
  Ellipsis,
  Link as LinkIcon,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  Workflow,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import type { Comment } from "#shared/comments.ts";
import type { TicketRef } from "#shared/common.ts";
import type { TicketDetail, TicketLink } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { type TicketChange, useReport, useTicketChange } from "@/lib/changes.ts";
import { copyText } from "@/lib/clipboard.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { Canceled } from "@/lib/errors.ts";
import { ticketsPath } from "@/lib/filters.ts";
import { notify } from "@/lib/notices.ts";
import {
  activityQuery,
  actorsQuery,
  labelsQuery,
  projectQuery,
  projectsQuery,
  queryClient,
  refreshLists,
  refreshTicket,
  spacesQuery,
  ticketQuery,
} from "@/lib/query.ts";
import { fullDay, useNow } from "@/lib/time.ts";
import { safeHref } from "@/lib/url.ts";
import { ticketPath } from "@/shell/nav.ts";
import {
  Activity,
  ActivityNote,
  Chip,
  Crumbs,
  DocTitle,
  Fold,
  Grid,
  Key,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  NeedList,
  Panel,
  Prop,
  PropList,
  QuickChips,
  Row,
  RowId,
  Rows,
  RowTitle,
  SelectMenu,
  StateGlyph,
  TextField,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { CommentBox, CommentEntry, withComment } from "./comments.tsx";
import { Markdown, Mono, MoreKey, nameOf, rich, Unread, useTitle, When } from "./parts.tsx";
import { RequestCard } from "./request-card.tsx";
import { sentence } from "./sentences.tsx";
import { Changed, TextEditor } from "./text-editor.tsx";
import { AttachmentWindow, LinksWindow } from "./ticket-dialogs.tsx";
import { LabelMenu, PriorityMenu, ProjectMenu, StateMenu } from "./ticket-fields.tsx";

type Part = { ticket: TicketDetail; change: (change: TicketChange) => void };

/** Reads the ticket again before a long text is replaced: an agent may have rewritten it. */
async function saveTexts(
  opened: TicketDetail,
  patch: Partial<Pick<TicketDetail, "title" | "description" | "agentNotes">>,
  overwrite: boolean,
): Promise<void> {
  const path = apiPath(`/tickets/${opened.key}`);
  if (!overwrite) {
    const now = await api.get<TicketDetail>(path);
    for (const field of Object.keys(patch) as (keyof typeof patch)[])
      if (now[field] !== opened[field] && now[field] !== patch[field]) throw new Changed();
  }
  queryClient.setQueryData(
    ticketQuery(opened.key).queryKey,
    await api.patch<TicketDetail>(path, patch),
  );
  refreshLists();
}

/** The title and the description, read or being written. */
function Document({
  ticket,
  editing,
  onClose,
}: {
  ticket: TicketDetail;
  editing: boolean;
  onClose: () => void;
}) {
  const t = useT();
  // What the person started from, even when the ticket is read again meanwhile.
  const opened = useRef(ticket);
  useEffect(() => {
    if (!editing) opened.current = ticket;
  }, [editing, ticket]);
  const [title, setTitle, clear] = useDraft(`title ${ticket.key}`, ticket.title);
  const [missing, setMissing] = useState(false);
  if (!editing)
    return ticket.description.trim() ? (
      <Markdown text={ticket.description} />
    ) : (
      <p className="text-ink-3">{t("ticket.noDescription")}</p>
    );
  return (
    <TextEditor
      draft={`description ${ticket.key}`}
      label={t("field.description")}
      value={ticket.description}
      onClose={() => {
        clear();
        onClose();
      }}
      onSave={async (description, overwrite) => {
        setMissing(!title.trim());
        if (!title.trim()) throw new Canceled();
        await saveTexts(opened.current, { title: title.trim(), description }, overwrite);
      }}
    >
      <h1 className="sr-only">{ticket.title}</h1>
      <TextField
        label={t("field.title")}
        autoFocus
        maxLength={MAX.title}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        error={missing ? t("form.title.missing") : undefined}
      />
    </TextEditor>
  );
}

function AgentNotes({ ticket }: { ticket: TicketDetail }) {
  const t = useT();
  const [opened, setOpened] = useState<TicketDetail | null>(null);
  const lines = ticket.agentNotes.trim() ? ticket.agentNotes.trim().split("\n").length : 0;
  return (
    <Fold
      className="mt-4"
      icon={<Bot aria-hidden />}
      title={t("ticket.agentNotes")}
      note={lines > 0 ? t.plural("ticket.lines", lines) : t("ticket.noNotes")}
    >
      {opened ? (
        <TextEditor
          draft={`notes ${ticket.key}`}
          label={t("ticket.agentNotes")}
          value={ticket.agentNotes}
          onClose={() => setOpened(null)}
          onSave={(agentNotes, overwrite) => saveTexts(opened, { agentNotes }, overwrite)}
        />
      ) : (
        <>
          {lines > 0 ? (
            <Markdown text={ticket.agentNotes} />
          ) : (
            <p className="text-ink-3">{t("ticket.agentNotes.text")}</p>
          )}
          <Key size="sm" className="mt-3" onClick={() => setOpened(ticket)}>
            <Pencil aria-hidden />
            {t("action.edit")}
          </Key>
        </>
      )}
    </Fold>
  );
}

function Section({
  title,
  aside,
  action,
  children,
}: {
  title: string;
  aside?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-5.5">
      <header className="mb-1.5 flex min-h-7 items-center gap-2.5">
        <h2 className="font-semibold">{title}</h2>
        {aside}
        <span className="flex-1" />
        {action}
      </header>
      {children}
    </section>
  );
}

const TicketLine = ({ ticket }: { ticket: TicketRef }) => (
  <Row phone="inline" link={<Link to={ticketPath(ticket.key)} />}>
    <StateGlyph state={ticket.state} />
    <RowId>{ticket.key}</RowId>
    <RowTitle>{ticket.title}</RowTitle>
  </Row>
);

function Children({ ticket }: { ticket: TicketDetail }) {
  const t = useT();
  const frame = useFrame();
  if (ticket.children.length === 0) return null;
  const kept = ticket.children.filter((c) => c.state !== "canceled" && c.state !== "duplicate");
  return (
    <Section
      title={t("ticket.children")}
      aside={<Chip>{`${kept.filter((c) => c.state === "done").length}/${kept.length}`}</Chip>}
      action={
        <Key size="sm" onClick={() => frame.create({ parent: ticket.key, space: ticket.space })}>
          <Plus aria-hidden />
          {t("action.add")}
        </Key>
      }
    >
      <Rows>
        {ticket.children.map((child) => (
          <TicketLine key={child.key} ticket={child} />
        ))}
      </Rows>
    </Section>
  );
}

function Attachments({ ticket, onAdd }: { ticket: TicketDetail; onAdd: () => void }) {
  const t = useT();
  const report = useReport();
  if (ticket.attachments.length === 0) return null;
  return (
    <Section
      title={t("attachment.title")}
      action={
        <Key size="sm" onClick={onAdd}>
          <Plus aria-hidden />
          {t("action.add")}
        </Key>
      }
    >
      <Rows>
        {ticket.attachments.map((item) => {
          const href = safeHref(item.url);
          return (
            <Row key={item.id} phone="inline">
              <Paperclip aria-hidden />
              <span className="min-w-0 flex-1">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hit block truncate font-medium text-ink underline-offset-2 hover:underline"
                  >
                    {item.title}
                  </a>
                ) : (
                  <span className="block truncate font-medium">{item.title}</span>
                )}
                {/* The site first: whoever attached the link chose the other words. */}
                <span className="block truncate text-xs text-ink-3">
                  {[href ? new URL(href).host : item.url, item.subtitle]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Key
                size="sm"
                iconOnly
                aria-label={t("attachment.remove", { title: item.title })}
                onClick={() =>
                  void api
                    .delete(apiPath(`/tickets/${ticket.key}/attachments/${item.id}`))
                    .then(() => refreshTicket(ticket.key))
                    .catch(report)
                }
              >
                <Trash2 aria-hidden />
              </Key>
            </Row>
          );
        })}
      </Rows>
    </Section>
  );
}

/** Comments and changes in one thread, the oldest first, then the box that adds a comment. */
function Thread({ ticket }: { ticket: TicketDetail }) {
  const t = useT();
  const now = useNow();
  const activity = useInfiniteQuery(activityQuery(ticket.key));
  const put = (comment: Comment) => {
    queryClient.setQueryData(
      ticketQuery(ticket.key).queryKey,
      (current) => current && { ...current, comments: withComment(current.comments, comment) },
    );
    refreshLists(["tickets", "overview", "activity"]);
  };
  const entries = [
    ...ticket.comments.map((comment) => ({
      at: comment.createdAt,
      id: `comment ${comment.id}`,
      node: <CommentEntry comment={comment} onChanged={put} />,
    })),
    ...(activity.data?.pages ?? [])
      .flatMap((page) => page.items)
      // The newest come first: the changes of one request share an instant, the sort keeps their order.
      .reverse()
      .filter((item) => item.kind !== "comment")
      .map((item) => ({
        at: item.at,
        id: `event ${item.id}`,
        node: (
          <ActivityNote>
            {item.actor.kind === "agent" && (
              <Bot
                role="img"
                aria-label={item.actor.name}
                className="mr-1 inline size-3.5 align-[-2px]"
              />
            )}
            <span className="font-medium text-ink-2">{nameOf(item.actor, item.actorLabel)}</span>{" "}
            {sentence(t, item, t("did.theTicket"), now)}, <When at={item.at} />
          </ActivityNote>
        ),
      })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return (
    <Section title={t("ticket.activity")}>
      <MoreKey query={activity} label={t("ticket.older")} className="mb-3" />
      <Activity className="mt-1.5">
        {entries.map((entry) => (
          <div key={entry.id}>{entry.node}</div>
        ))}
      </Activity>
      <div className="mt-4">
        <CommentBox path={`/tickets/${ticket.key}`} onAdded={put} />
      </div>
    </Section>
  );
}

function LinkProps({ links, onEdit }: { links: readonly TicketLink[]; onEdit: () => void }) {
  const t = useT();
  const kinds = ["blocked_by", "blocks", "related", "duplicate_of", "duplicated_by"] as const;
  return (
    <>
      {kinds.map((kind) => {
        const some = links.filter((link) => link.kind === kind);
        if (some.length === 0) return null;
        return (
          <Prop key={kind} label={t(`link.${kind}`)}>
            <span className="flex flex-wrap gap-x-3 py-1 coarse:gap-y-1.5">
              {some.map((link) => (
                <Link
                  key={link.id}
                  to={ticketPath(link.ticket.key)}
                  title={link.ticket.title}
                  className="hit inline-flex min-h-6 items-center gap-1.5 text-ink no-underline hover:underline"
                >
                  <StateGlyph state={link.ticket.state} />
                  <Mono className="font-normal">{link.ticket.key}</Mono>
                </Link>
              ))}
            </span>
          </Prop>
        );
      })}
      <Prop label={t("link.title")} empty>
        <Key size="sm" onClick={onEdit}>
          {links.length > 0 ? <Pencil aria-hidden /> : <Plus aria-hidden />}
          {t(links.length > 0 ? "action.edit" : "action.add")}
        </Key>
      </Prop>
    </>
  );
}

function Properties({ ticket, change, onLinks }: Part & { onLinks: () => void }) {
  const t = useT();
  const { data: projects = [] } = useQuery(projectsQuery);
  const { data: labels = [] } = useQuery(labelsQuery);
  const { data: actors = [] } = useQuery(actorsQuery);
  const { data: project } = useQuery({
    ...projectQuery(ticket.project?.key ?? ""),
    enabled: ticket.project !== null,
  });
  const milestones = project?.milestones ?? (ticket.milestone ? [ticket.milestone] : []);
  const people = [
    ...actors,
    ...(ticket.assignee && !actors.some((actor) => actor.id === ticket.assignee?.id)
      ? [ticket.assignee]
      : []),
  ];
  return (
    <PropList>
      <Prop label={t("field.state")}>
        <StateMenu
          value={ticket.state}
          onChange={(state) => change({ patch: { state }, preview: { state } })}
        />
      </Prop>
      <Prop label={t("field.priority")}>
        <PriorityMenu
          value={ticket.priority}
          onChange={(priority) => change({ patch: { priority }, preview: { priority } })}
        />
      </Prop>
      <Prop label={t("field.assignee")}>
        <SelectMenu
          aria-label={t("field.assignee")}
          size="sm"
          value={String(ticket.assignee?.id ?? "")}
          onValueChange={(id) => {
            const assignee = people.find((actor) => String(actor.id) === id) ?? null;
            change({ patch: { assignee: assignee?.id ?? null }, preview: { assignee } });
          }}
          options={[
            { value: "", label: t("field.nobody") },
            ...people.map((actor) => ({
              value: String(actor.id),
              label: actor.name,
              icon: actor.kind === "agent" ? <Bot aria-hidden /> : undefined,
            })),
          ]}
        />
      </Prop>
      <Prop label={t("field.labels")}>
        <LabelMenu
          value={ticket.labels}
          labels={labels}
          onChange={(names) =>
            change({
              patch: {
                addLabels: names.filter((name) => !ticket.labels.includes(name)),
                removeLabels: ticket.labels.filter((name) => !names.includes(name)),
              },
              preview: { labels: [...names] },
            })
          }
        />
      </Prop>
      <Prop label={t("field.project")}>
        <ProjectMenu
          value={ticket.project?.key ?? null}
          projects={projects}
          space={ticket.space}
          onChange={(key) => {
            const next = projects.find((item) => item.key === key);
            change({
              patch: { project: key },
              // A milestone belongs to its project: it goes with it.
              preview: {
                project: next ? { key: next.key, name: next.name } : null,
                milestone: null,
              },
            });
          }}
        />
      </Prop>
      {ticket.project && milestones.length > 0 && (
        <Prop label={t("field.milestone")}>
          <SelectMenu
            aria-label={t("field.milestone")}
            size="sm"
            value={String(ticket.milestone?.id ?? "")}
            onValueChange={(id) => {
              const milestone = milestones.find((item) => String(item.id) === id);
              change({
                patch: { milestone: milestone?.id ?? null },
                preview: {
                  milestone: milestone ? { id: milestone.id, name: milestone.name } : null,
                },
              });
            }}
            options={[
              { value: "", label: t("field.none") },
              ...milestones.map((item) => ({ value: String(item.id), label: item.name })),
            ]}
          />
        </Prop>
      )}
      {ticket.parent && (
        <Prop label={t("field.parent")}>
          <Link
            to={ticketPath(ticket.parent.key)}
            title={ticket.parent.title}
            className="hit inline-flex items-center gap-1.5 text-ink no-underline hover:underline"
          >
            <StateGlyph state={ticket.parent.state} />
            <Mono className="font-normal">{ticket.parent.key}</Mono>
          </Link>
        </Prop>
      )}
      <LinkProps links={ticket.links} onEdit={onLinks} />
      {ticket.gitBranch && (
        <Prop label={t("field.branch")} mono>
          <span title={ticket.gitBranch}>{ticket.gitBranch}</span>
        </Prop>
      )}
      {ticket.dueDate && (
        <Prop label={t("field.dueDate")} mono>
          {fullDay(t.language, ticket.dueDate)}
        </Prop>
      )}
      <Prop label={t("field.created")} mono>
        <When at={ticket.createdAt} as="day" />
      </Prop>
      <Prop label={t("field.updated")} mono>
        <When at={ticket.updatedAt} as="day" />
      </Prop>
    </PropList>
  );
}

function Sheet({ ticket }: { ticket: TicketDetail }) {
  const t = useT();
  const frame = useFrame();
  const { data: spaces } = useQuery(spacesQuery);
  const { mutate: change } = useTicketChange(ticket.key);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<"links" | "attachment" | null>(null);

  const requests = [...ticket.requests].sort(
    (a, b) => Number(b.state === "open") - Number(a.state === "open"),
  );
  const archived = ticket.archivedAt !== null;
  return (
    <>
      <Crumbs
        items={[
          <Link
            key="space"
            to={ticketsPath({ space: [ticket.space] })}
            className="hit text-inherit no-underline hover:underline"
          >
            {spaces?.find((space) => space.key === ticket.space)?.name ?? ticket.space}
          </Link>,
          ...(ticket.parent
            ? [
                <Link
                  key="parent"
                  to={ticketPath(ticket.parent.key)}
                  className="hit text-inherit no-underline hover:underline"
                >
                  <Mono>{ticket.parent.key}</Mono>
                </Link>,
              ]
            : []),
          <Mono key="ticket">{ticket.key}</Mono>,
        ]}
      />
      <Grid layout="ticket">
        <Panel>
          {!editing && (
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <DocTitle>{ticket.title}</DocTitle>
              </div>
              <Key size="sm" onClick={() => setEditing(true)}>
                <Pencil aria-hidden />
                <span className="phone:sr-only">{t("action.edit")}</span>
              </Key>
              <Menu>
                <MenuTrigger>
                  <Key size="sm" iconOnly aria-label={t("ticket.actions")}>
                    <Ellipsis aria-hidden />
                  </Key>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuItem
                    icon={<LinkIcon aria-hidden />}
                    onSelect={() =>
                      void copyText(window.location.origin + ticketPath(ticket.key)).then((done) =>
                        notify(
                          done
                            ? { tone: "done", text: t("copy.link") }
                            : { tone: "problem", text: t("copy.refused") },
                        ),
                      )
                    }
                  >
                    {t("ticket.copyLink")}
                  </MenuItem>
                  <MenuItem
                    icon={<CornerDownRight aria-hidden />}
                    onSelect={() => frame.create({ parent: ticket.key, space: ticket.space })}
                  >
                    {t("ticket.newChild")}
                  </MenuItem>
                  <MenuItem icon={<Workflow aria-hidden />} onSelect={() => setOpen("links")}>
                    {t("link.title")}
                  </MenuItem>
                  <MenuItem icon={<Paperclip aria-hidden />} onSelect={() => setOpen("attachment")}>
                    {t("attachment.add")}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    icon={archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                    onSelect={() =>
                      change({
                        patch: { archived: !archived },
                        preview: { archivedAt: archived ? null : new Date().toISOString() },
                      })
                    }
                  >
                    {t(archived ? "ticket.unarchive" : "ticket.archive")}
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
          )}
          {archived && (
            <p className="mb-3 text-ink-3">
              {rich(t("ticket.archived"), { date: <When at={ticket.archivedAt ?? ""} /> })}
            </p>
          )}
          {!editing && (
            <QuickChips>
              <StateMenu
                value={ticket.state}
                onChange={(state) => change({ patch: { state }, preview: { state } })}
              />
              <PriorityMenu
                value={ticket.priority}
                onChange={(priority) => change({ patch: { priority }, preview: { priority } })}
              />
            </QuickChips>
          )}
          <Document ticket={ticket} editing={editing} onClose={() => setEditing(false)} />
          <AgentNotes ticket={ticket} />
          {requests.length > 0 && (
            <Section title={t("ticket.requests")}>
              <NeedList>
                {requests.map((request) => (
                  <RequestCard key={request.id} request={request} onTicket />
                ))}
              </NeedList>
            </Section>
          )}
          <Children ticket={ticket} />
          <Attachments ticket={ticket} onAdd={() => setOpen("attachment")} />
          <Thread ticket={ticket} />
        </Panel>
        <aside aria-label={t("ticket.properties")}>
          <Panel>
            <Properties ticket={ticket} change={change} onLinks={() => setOpen("links")} />
          </Panel>
        </aside>
      </Grid>
      {open === "links" && <LinksWindow ticket={ticket} onClose={() => setOpen(null)} />}
      {open === "attachment" && <AttachmentWindow ticket={ticket} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A ticket: its texts, its thread, and its properties on the side. */
export default function Ticket() {
  const { key = "" } = useParams();
  const id = key.toUpperCase();
  const ticket = useQuery(ticketQuery(id));
  // Read together: the thread does not grow under the eyes once the ticket is there.
  const activity = useInfiniteQuery(activityQuery(id));
  useTitle(ticket.data ? `${ticket.data.key} ${ticket.data.title}` : id);
  if (!ticket.data || activity.isPending)
    return <Unread query={ticket} className="mt-10.5 min-h-120" />;
  return <Sheet key={id} ticket={ticket.data} />;
}
