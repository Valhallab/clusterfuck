import "../strict-csp.ts";
import {
  ArrowRight,
  Bot,
  CircleDashed,
  Copy,
  Ellipsis,
  FolderKanban,
  KeyRound,
  LifeBuoy,
  List,
  ListChecks,
  Pencil,
  Plus,
  ShieldCheck,
  Signal,
  Smartphone,
  Tag as TagIcon,
  Trash2,
  X,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { PRIORITIES, TICKET_STATES, type TicketState } from "#shared/common.ts";
import { useT } from "@/i18n/index.ts";
import { AppShell } from "@/shell/app-shell.tsx";
import { PATHS } from "@/shell/nav.ts";
import { appearanceStore } from "@/styles/appearance.ts";
import {
  AccentFields,
  ActionKey,
  Activity,
  ActivityEvent,
  ActivityNote,
  Avatar,
  BotBadge,
  CheckBox,
  Chip,
  ContextArea,
  Crumbs,
  Dialog,
  Divider,
  DocTitle,
  DotBar,
  DotMatrix,
  Empty,
  Facts,
  Field,
  Figure,
  Fold,
  Gate,
  GateDots,
  Grid,
  GroupHeader,
  Kbd,
  Key,
  LanguageField,
  Led,
  Legend,
  MainActionKey,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuOptions,
  MenuSeparator,
  MenuSub,
  MenuTrigger,
  NeedCard,
  NeedList,
  PageHead,
  Panel,
  PanelHeader,
  PriorityGlyph,
  ProjectRow,
  Prop,
  PropList,
  Prose,
  QuickChip,
  QuickChips,
  Readout,
  ReplyBox,
  Rows,
  SearchField,
  Segmented,
  SelectionBar,
  SelectMenu,
  StateGlyph,
  Strip,
  Switch,
  Tag,
  TextArea,
  TextField,
  ThemeField,
  TicketRow,
  TokenRow,
  Toolbar,
  Tooltip,
  usePageTurn,
} from "@/ui/index.ts";
import {
  BRANCH,
  CLOSED_TOTAL,
  DAYS,
  type DemoLabel,
  LABELS,
  OPENED_TOTAL,
  PROJECTS,
  SAMPLE_FILE,
  TICKETS,
  useDemoT,
} from "./data.ts";
import { type DemoKey, en } from "./en.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `?theme=dark&accent=8E7CFF&lang=fr` on a demonstration page sets the appearance (for captures). */
function useAppearanceFromAddress() {
  const [params] = useSearchParams();
  const theme = params.get("theme");
  const accent = params.get("accent");
  const language = params.get("lang");
  useEffect(() => {
    appearanceStore().set({
      ...(theme ? { theme: theme as "dark" } : {}),
      ...(accent ? { accent } : {}),
      ...(language ? { language: language as "fr" } : {}),
    });
  }, [theme, accent, language]);
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-8">
      <h2 id={`${id}-title`} className="px-1 pb-3 text-xl font-medium tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Sample({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-line py-3 first:pt-0 last:border-0 last:pb-0">
      <p className="mb-2 text-xs text-ink-3">{label}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">{children}</div>
    </div>
  );
}

const Mono = ({ children }: { children: ReactNode }) => (
  <code className="font-mono text-mono">{children}</code>
);

/** Every component in every state, with invented data. Kept in the application at /demo. */
export default function Demo() {
  useAppearanceFromAddress();
  const t = useT();
  const d = useDemoT();
  const [period, setPeriod] = useState<"7" | "30" | "90">("30");
  const [view, setView] = useState<"list" | "groups" | "projects">("groups");
  const [code, setCode] = useState(true);
  const [reply, setReply] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<TicketState>("in_progress");
  const [filters, setFilters] = useState({ bug: true, feature: false });
  const [picked, setPicked] = useState<readonly string[]>([]);

  /** Demo data holds either a dictionary key or a proper name. */
  const text = (value: string) => (value in en ? d(value as DemoKey) : value);
  const label = (l: DemoLabel) => ({ name: text(l.name), color: l.color });
  const date = ([day, month]: readonly [number, number]) =>
    new Intl.DateTimeFormat(d.language, { day: "numeric", month: "short" }).format(
      new Date(2026, month - 1, day),
    );
  const who = (kind?: "bot" | "me") =>
    kind === "bot" ? (
      <BotBadge label={d("agent")} />
    ) : kind === "me" ? (
      <Avatar initials="CR" label="Camille R." />
    ) : undefined;
  const decide = <Tag color={LABELS.decide.color}>{d("toDecide")}</Tag>;
  const groups = TICKET_STATES.map((s) => ({
    state: s,
    tickets: TICKETS.filter((ticket) => ticket.state === s),
  })).filter((group) => group.tickets.length > 0);
  const priorities = PRIORITIES.map((p) => ({
    value: p,
    label: t(`priority.${p}`),
    icon: <PriorityGlyph priority={p} decorative />,
  }));
  const pick = (ids: readonly string[], on: boolean) =>
    setPicked((before) => [...before.filter((id) => !ids.includes(id)), ...(on ? ids : [])]);
  /** The same entries behind the key of a row and its right-click. */
  const rowMenu = (id: string) => (
    <>
      <MenuSub icon={<Signal aria-hidden />} label={d("priority")}>
        <MenuOptions value="high" onValueChange={() => {}} options={priorities} />
      </MenuSub>
      <MenuItem icon={<Copy aria-hidden />}>{d("copyLink")}</MenuItem>
      <MenuSeparator />
      <MenuItem icon={<ListChecks aria-hidden />} note="X" onSelect={() => pick([id], true)}>
        {t("tickets.pick")}
      </MenuItem>
    </>
  );

  return (
    <AppShell
      searchShortcut="Ctrl K"
      organisation="Nova"
      counts={{ [PATHS.inbox]: 3, [PATHS.tickets]: 59, [PATHS.projects]: 4 }}
      hot={[PATHS.inbox]}
      spaces={[
        { key: "NV", name: "Nova", to: `${PATHS.tickets}?space=NV`, count: 42 },
        { key: "LAB", name: d("space.lab"), to: `${PATHS.tickets}?space=LAB`, count: 17 },
      ]}
      agents={[
        { name: d("agent.batch"), state: "work", since: "38 min" },
        { name: d("agent.orchestrator"), state: "live", since: "2 min" },
        { name: d("agent.lab"), state: "off", since: "3 h" },
      ]}
      user={{ name: "Camille R.", role: d("owner"), initials: "CR" }}
      creations={[
        { icon: List, label: t("action.newTicket"), note: "C" },
        { icon: FolderKanban, label: t("action.newProject") },
      ]}
    >
      <PageHead title={d("title")} subtitle={d("subtitle")}>
        <Key asChild size="sm">
          <Link to={`${PATHS.demo}/sign-in`}>
            {d("signInScreen")}
            <ArrowRight aria-hidden />
          </Link>
        </Key>
      </PageHead>

      <Panel id="appearance">
        <PanelHeader title={d("appearance")} />
        <ThemeField />
        <AccentFields />
        <LanguageField />
      </Panel>

      <Section id="overview" title={d("overview")}>
        <PageHead title={d("overview")} subtitle={d("overview.date")}>
          <Segmented
            aria-label={d("period")}
            fill
            className="desk:inline-flex desk:w-auto"
            value={period}
            onValueChange={setPeriod}
            options={[
              { value: "7", label: d("period.7") },
              { value: "30", label: d("period.30") },
              { value: "90", label: d("period.90") },
            ]}
          />
          <Key variant="primary" className="phone:hidden">
            <Plus aria-hidden />
            {t("action.newTicket")}
          </Key>
        </PageHead>
        <Grid layout="overview">
          <Panel>
            <PanelHeader title={d("closedTickets")}>
              <Legend
                items={[
                  { label: d("legend.closed"), mark: "solid" },
                  { label: d("legend.opened"), mark: "ring" },
                ]}
              />
            </PanelHeader>
            <Readout
              display={
                <Figure
                  value={CLOSED_TOTAL}
                  label={d("closed.label")}
                  caption={d("closed.caption")}
                />
              }
              facts={
                <Facts
                  items={[
                    { label: d("facts.open"), value: 59 },
                    { label: t("state.in_progress"), value: 2 },
                    { label: t("state.in_review"), value: 3 },
                  ]}
                />
              }
            >
              <DotMatrix
                columns={DAYS}
                summary={d("closed.summary", { closed: CLOSED_TOTAL, opened: OPENED_TOTAL })}
                axis={[d("axis.start"), "29", d("axis.mid"), "13", d("axis.today")]}
              />
            </Readout>
            <Strip
              className="mt-4"
              action={
                <Key size="sm">
                  {d("open")}
                  <ArrowRight aria-hidden />
                </Key>
              }
            >
              <b>{d("strip.lead")}</b> {d("strip.text")}
            </Strip>
          </Panel>
          <Panel>
            <PanelHeader title={d("forYou")} aside={<Chip>3</Chip>}>
              <Key size="sm">{d("seeAll")}</Key>
            </PanelHeader>
            <NeedList>
              <NeedCard
                id="NV-12"
                tag={decide}
                when={d("need.1.when")}
                title={d("need.1.title")}
                link={<Link to="#overview" />}
              >
                {d("need.1.text")}
              </NeedCard>
              <NeedCard id="NV-36" tag={decide} when={d("need.2.when")} title={d("need.2.title")}>
                {d("need.2.text")}
              </NeedCard>
              <NeedCard id="LAB-4" tag={decide} when={d("need.3.when")} title={d("need.3.title")}>
                {d("need.3.text")}
              </NeedCard>
            </NeedList>
          </Panel>
        </Grid>
        <Grid layout="two" className="mt-4">
          <Panel>
            <PanelHeader title={d("projects")}>
              <Key size="sm">{d("allProjects")}</Key>
            </PanelHeader>
            <Rows>
              {PROJECTS.map((p) => (
                <ProjectRow
                  key={p.name}
                  name={text(p.name)}
                  spaces={p.spaces}
                  percent={p.percent}
                  link={<Link to="#overview" />}
                />
              ))}
            </Rows>
          </Panel>
          <Panel>
            <PanelHeader title={d("agents")}>
              <Legend items={[{ label: d("agents.active"), mark: "live" }]} />
            </PanelHeader>
            <Activity>
              <ActivityEvent who={<BotBadge />} name={d("agent.batch")} when={d("agent.1.when")}>
                {d("agent.1.text")} <Mono>{BRANCH}</Mono>.
              </ActivityEvent>
              <ActivityEvent
                who={<BotBadge />}
                name={d("agent.orchestrator")}
                when={d("agent.2.when")}
              >
                {d("agent.2.text")}
              </ActivityEvent>
              <ActivityEvent who={<BotBadge />} name={d("agent.lab")} when={d("agent.3.when")}>
                {d("agent.3.text")}
              </ActivityEvent>
            </Activity>
          </Panel>
        </Grid>
      </Section>

      <Section id="tickets" title={d("ticketList")}>
        <Panel>
          <Toolbar>
            <SearchField label={d("filter")} />
            <Key size="sm">
              <CircleDashed aria-hidden />
              {d("status")}
            </Key>
            <Key size="sm">
              <Signal aria-hidden />
              {d("priority")}
            </Key>
            <Menu>
              <MenuTrigger>
                <Key size="sm">
                  <TagIcon aria-hidden />
                  {d("label")}
                </Key>
              </MenuTrigger>
              <MenuContent>
                <MenuLabel>{d("labels")}</MenuLabel>
                <MenuCheckItem
                  checked={filters.bug}
                  onCheckedChange={(bug) => setFilters({ ...filters, bug })}
                >
                  <Tag color={LABELS.bug.color}>Bug</Tag>
                </MenuCheckItem>
                <MenuCheckItem
                  checked={filters.feature}
                  onCheckedChange={(feature) => setFilters({ ...filters, feature })}
                >
                  <Tag color={LABELS.feature.color}>Feature</Tag>
                </MenuCheckItem>
              </MenuContent>
            </Menu>
            <Key size="sm">
              <FolderKanban aria-hidden />
              {d("project")}
            </Key>
          </Toolbar>
          <Rows>
            {groups.map((group) => {
              const ids = group.tickets.map((ticket) => ticket.id);
              const some = ids.filter((id) => picked.includes(id)).length;
              return (
                <Fragment key={group.state}>
                  <GroupHeader
                    mark={<StateGlyph state={group.state} decorative />}
                    count={group.tickets.length}
                    before={
                      <CheckBox
                        aria-label={t("tickets.selectGroup", { state: t(`state.${group.state}`) })}
                        checked={some === ids.length}
                        mixed={some > 0 && some < ids.length}
                        onCheckedChange={(on) => pick(ids, on)}
                      />
                    }
                  >
                    {t(`state.${group.state}`)}
                  </GroupHeader>
                  {group.tickets.map((ticket) => (
                    <ContextArea key={ticket.id} menu={rowMenu(ticket.id)}>
                      <TicketRow
                        id={ticket.id}
                        title={d(`ticket.${ticket.id}` as DemoKey)}
                        state={ticket.state}
                        priority={ticket.priority}
                        labels={ticket.labels.map(label)}
                        meta={ticket.meta}
                        who={who(ticket.who)}
                        when={date(ticket.when)}
                        link={<Link to="#ticket" />}
                        before={
                          <CheckBox
                            aria-label={t("tickets.select", { ticket: ticket.id })}
                            checked={picked.includes(ticket.id)}
                            onCheckedChange={(on) => pick([ticket.id], on)}
                          />
                        }
                        after={
                          <Menu>
                            <MenuTrigger>
                              <Key
                                size="sm"
                                iconOnly
                                aria-label={t("tickets.actions", { ticket: ticket.id })}
                              >
                                <Ellipsis aria-hidden />
                              </Key>
                            </MenuTrigger>
                            <MenuContent align="end">{rowMenu(ticket.id)}</MenuContent>
                          </Menu>
                        }
                      />
                    </ContextArea>
                  ))}
                </Fragment>
              );
            })}
          </Rows>
        </Panel>
        {picked.length > 0 && (
          <SelectionBar aria-label={t("tickets.selection")}>
            <span className="mr-1.5 font-medium whitespace-nowrap">
              {t.plural("tickets.selected", picked.length)}
            </span>
            <Key size="sm">
              <Signal aria-hidden />
              {d("priority")}
            </Key>
            <Key
              size="sm"
              iconOnly
              aria-label={t("tickets.unselect")}
              onClick={() => setPicked([])}
            >
              <X aria-hidden />
            </Key>
          </SelectionBar>
        )}
      </Section>

      <Section id="ticket" title={d("ticketSheet")}>
        <Crumbs items={["Nova", <Mono key="id">NV-41</Mono>]} />
        <Grid layout="ticket">
          <Panel>
            <DocTitle>{d("ticket.NV-41")}</DocTitle>
            <QuickChips>
              <QuickChip>
                <StateGlyph state="in_progress" decorative />
                {t("state.in_progress")}
              </QuickChip>
              <QuickChip>
                <PriorityGlyph priority="urgent" decorative />
                {t("priority.urgent")}
              </QuickChip>
              <QuickChip>
                <Bot aria-hidden />
                {d("agent.batch")}
              </QuickChip>
            </QuickChips>
            <Prose>
              <p>{d("sheet.intro")}</p>
              <h3>{d("expected")}</h3>
              <ul>
                <li>{d("expected.1")}</li>
                <li>{d("expected.2")}</li>
                <li>{d("expected.3")}</li>
              </ul>
            </Prose>
            <Fold
              className="mt-4"
              icon={<Bot aria-hidden />}
              title={d("agentNotes")}
              note={d("agentNotes.count")}
            >
              <Prose>
                <p>
                  {d("agentNotes.text")} <code>{SAMPLE_FILE}</code>
                </p>
              </Prose>
            </Fold>
            <h3 className="mt-5.5 mb-1.5 font-semibold">{d("activity")}</h3>
            <Activity className="mt-1.5">
              <ActivityNote>{d("activity.created")}</ActivityNote>
              <ActivityEvent
                who={<BotBadge label={d("agent")} />}
                name={d("agent.batch")}
                when={d("when.1")}
              >
                {d("activity.fix")} <Mono>{BRANCH}</Mono>.
              </ActivityEvent>
              <ActivityNote>{d("activity.moved")}</ActivityNote>
              <ActivityEvent
                who={<Avatar initials="CR" label="Camille R." />}
                name="Camille R."
                when={d("when.2")}
              >
                {d("activity.sent")}
              </ActivityEvent>
            </Activity>
            <div className="mt-4">
              <ReplyBox
                who={<Avatar initials="CR" />}
                value={reply}
                onValueChange={setReply}
                onSubmit={() => setReply("")}
              />
            </div>
          </Panel>
          <Panel>
            <PropList>
              <Prop label={d("status")}>
                <SelectMenu
                  aria-label={d("status")}
                  size="sm"
                  value={state}
                  onValueChange={setState}
                  options={TICKET_STATES.map((s) => ({
                    value: s,
                    label: t(`state.${s}`),
                    icon: <StateGlyph state={s} decorative />,
                  }))}
                />
              </Prop>
              <Prop label={d("priority")}>
                <PriorityGlyph priority="urgent" decorative />
                {t("priority.urgent")}
              </Prop>
              <Prop label={d("assignee")}>
                <BotBadge />
                {d("agent.batch")}
              </Prop>
              <Prop label={d("labels")}>
                <Tag color={LABELS.bug.color}>Bug</Tag>
              </Prop>
              <Prop label={d("project")} empty>
                {d("none")}
              </Prop>
              <Prop label={d("blockedBy")} empty>
                {d("nothing")}
              </Prop>
              <Prop label={d("linkedTo")}>
                <StateGlyph state="duplicate" />
                <span className="font-mono text-mono font-normal">NV-19</span>
              </Prop>
              <Prop label={d("branch")} mono>
                {BRANCH}
              </Prop>
              <Prop label={d("created")} mono>
                {d("date.created")}
              </Prop>
              <Prop label={d("updated")} mono>
                {d("date.updated")}
              </Prop>
            </PropList>
          </Panel>
        </Grid>
      </Section>

      <Section id="settings" title={d("settings")}>
        <Panel>
          <PanelHeader title={d("security")} />
          <Field
            icon={<KeyRound aria-hidden />}
            label={d("passkey.computer")}
            hint={d("passkey.computer.hint")}
          >
            <Key size="sm">{d("remove")}</Key>
          </Field>
          <Field
            icon={<Smartphone aria-hidden />}
            label={d("passkey.phone")}
            hint={d("passkey.phone.hint")}
          >
            <Key size="sm">{d("remove")}</Key>
          </Field>
          <Field
            icon={<ShieldCheck aria-hidden />}
            label={d("code")}
            hint={d("code.hint")}
            labelId="demo-code"
          >
            <Switch aria-labelledby="demo-code" checked={code} onCheckedChange={setCode} />
          </Field>
          <Field
            icon={<LifeBuoy aria-hidden />}
            label={d("backupCodes")}
            hint={d("backupCodes.hint")}
          >
            <Key size="sm">{d("regenerate")}</Key>
          </Field>
        </Panel>

        <Panel className="mt-4">
          <PanelHeader title={d("agentTokens")}>
            <Key variant="primary" size="sm" onClick={() => setOpen(true)}>
              <Plus aria-hidden />
              {d("createToken")}
            </Key>
          </PanelHeader>
          <Rows>
            <TokenRow
              name={d("agent.orchestrator")}
              scope={d("scope.readWrite")}
              spaces={d("allSpaces")}
              lastUsed={d("used.2min")}
              action={<Key size="sm">{d("revoke")}</Key>}
            />
            <TokenRow
              name={d("token.sessions")}
              scope={d("scope.readWrite")}
              spaces={d("allSpaces")}
              lastUsed={d("used.38min")}
              action={<Key size="sm">{d("revoke")}</Key>}
            />
            <TokenRow
              name={d("token.readOnly")}
              scope={d("scope.read")}
              spaces="Nova"
              lastUsed={d("used.never")}
              action={<Key size="sm">{d("revoke")}</Key>}
            />
          </Rows>
        </Panel>

        <Dialog
          open={open}
          onOpenChange={setOpen}
          title={d("createToken")}
          description={d("dialog.text")}
          footer={
            <>
              <Key onClick={() => setOpen(false)}>{d("cancel")}</Key>
              <ActionKey
                pendingLabel={d("creating")}
                successLabel={d("tokenCreated")}
                onAction={() => wait(900).then(() => setOpen(false))}
              >
                {d("createTheToken")}
              </ActionKey>
            </>
          }
        >
          <TextField label={d("tokenName")} placeholder={d("token.sessions")} maxLength={60} />
          <TextField label={d("spaces")} hint={d("spaces.hint")} placeholder="NV, LAB" mono />
        </Dialog>
      </Section>

      <Section id="components" title={d("bricks")}>
        <Grid layout="halves">
          <Panel id="keys">
            <PanelHeader title={d("keys")} />
            <Sample label={d("keys.variants")}>
              <Key>{d("open")}</Key>
              <Key variant="primary">
                <Plus aria-hidden />
                {t("action.newTicket")}
              </Key>
              <Key variant="dark">{d("publish")}</Key>
            </Sample>
            <Sample label={d("keys.sizes")}>
              <Key size="sm">{d("remove")}</Key>
              <Key>{d("remove")}</Key>
              <Key size="lg">{d("remove")}</Key>
              <Key size="sm" variant="primary">
                {d("create")}
              </Key>
              <Key size="lg" variant="primary">
                {d("continue")}
              </Key>
            </Sample>
            <Sample label={d("keys.icon")}>
              <Tooltip label={d("edit")}>
                <Key iconOnly aria-label={d("edit")}>
                  <Pencil aria-hidden />
                </Key>
              </Tooltip>
              <Tooltip label={d("copyLink")}>
                <Key iconOnly size="sm" aria-label={d("copyLink")}>
                  <Copy aria-hidden />
                </Key>
              </Tooltip>
              <Tooltip label={t("action.newTicket")}>
                <Key iconOnly variant="primary" aria-label={t("action.newTicket")}>
                  <Plus aria-hidden />
                </Key>
              </Tooltip>
            </Sample>
            <Sample label={d("keys.disabled")}>
              <Key disabled>{d("open")}</Key>
              <Key variant="primary" disabled>
                {t("action.newTicket")}
              </Key>
              <Key variant="dark" disabled>
                {d("publish")}
              </Key>
            </Sample>
            <Sample label={d("keys.action")}>
              <ActionKey
                pendingLabel={d("saving")}
                successLabel={d("saved")}
                onAction={() => wait(1200)}
              >
                {d("save")}
              </ActionKey>
              <ActionKey
                size="lg"
                pendingLabel={d("sending")}
                errorLabel={d("notSent")}
                onAction={() => wait(900).then(() => Promise.reject(new Error("offline")))}
              >
                {d("send")}
              </ActionKey>
            </Sample>
            <Sample label={d("keys.main")}>
              <MainActionKey
                pendingLabel={d("main.creating")}
                successLabel={d("main.created")}
                onAction={() => wait(1400)}
              >
                {d("main.create")}
              </MainActionKey>
            </Sample>
            <Sample label={d("keys.segments")}>
              <Segmented
                aria-label={d("view")}
                value={view}
                onValueChange={setView}
                options={[
                  { value: "list", label: d("view.list") },
                  { value: "groups", label: d("view.groups") },
                  { value: "projects", label: d("projects") },
                ]}
              />
              <Kbd>Ctrl K</Kbd>
              <Kbd>{d("enter")}</Kbd>
            </Sample>
          </Panel>

          <Panel id="marks">
            <PanelHeader title={d("marks")} />
            <Sample label={d("marks.states")}>
              {TICKET_STATES.map((s) => (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <StateGlyph state={s} decorative />
                  {t(`state.${s}`)}
                </span>
              ))}
            </Sample>
            <Sample label={d("marks.priorities")}>
              {PRIORITIES.map((p) => (
                <span key={p} className="inline-flex items-center gap-1.5">
                  <PriorityGlyph priority={p} decorative />
                  {t(`priority.${p}`)}
                </span>
              ))}
            </Sample>
            <Sample label={d("labels")}>
              {Object.values(LABELS).map((l) => (
                <Tag key={l.name} color={l.color}>
                  {text(l.name)}
                </Tag>
              ))}
              <Tag>{d("marks.noColor")}</Tag>
            </Sample>
            <Sample label={d("marks.chips")}>
              <Chip>3</Chip>
              <Chip>{d("scope.readWrite")}</Chip>
              <span className="inline-flex items-center gap-1.5">
                <Led state="live" />
                {d("led.live")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Led state="work" />
                {d("led.work")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Led />
                {d("led.off")}
              </span>
              <Avatar initials="CR" label="Camille R." />
              <BotBadge label={d("agent")} />
            </Sample>
            <Sample label={d("marks.switch")}>
              <Switch aria-label={d("switch.on")} defaultChecked />
              <Switch aria-label={d("switch.off")} />
              <Switch aria-label={d("switch.disabled")} disabled />
              <Switch aria-label={d("switch.disabledOn")} disabled defaultChecked />
            </Sample>
            <Sample label={d("marks.progress")}>
              {([0, 1, 50, 99, 100] as const).map((value) => (
                <DotBar key={value} value={value} label={d(`progress.${value}`)} columns={30} />
              ))}
            </Sample>
          </Panel>

          <Panel id="fields">
            <PanelHeader title={d("fields")} />
            <TextField
              label={d("email")}
              type="email"
              placeholder="you@nova.example"
              autoComplete="off"
            />
            <TextField
              label={d("tokenName")}
              hint={d("tokenName.hint")}
              defaultValue={d("token.sessions")}
            />
            <TextField
              label={d("code")}
              mono
              inputMode="numeric"
              defaultValue="12 34"
              error={d("code.error")}
            />
            <TextField label={d("disabledField")} defaultValue={d("notEditable")} disabled />
            <TextArea label={d("description")} placeholder={d("description.placeholder")} />
            <div className="mt-3">
              <SearchField label={d("searchTicket")} />
            </div>
          </Panel>

          <Panel id="displays">
            <PanelHeader title={d("displays")} />
            <Sample label={d("displays.figure")}>
              <Figure value={7} label={d("figure.urgent")} caption={d("figure.urgent.caption")} />
              <Figure value={1284} label={d("figure.total")} />
            </Sample>
            <Sample label={d("displays.matrix")}>
              <DotMatrix
                className="w-full"
                columns={DAYS.slice(0, 14).map((day) => ({
                  solid: day.solid * 4,
                  ring: (day.ring ?? 0) * 3,
                }))}
                summary={d("matrix.tall")}
                highlight={-1}
              />
              <DotMatrix
                className="w-full"
                columns={DAYS.slice(0, 14).map(() => ({ solid: 0 }))}
                summary={d("matrix.empty")}
              />
            </Sample>
          </Panel>

          <Panel id="menus">
            <PanelHeader title={d("menus")} />
            <Sample label={d("menus.sample")}>
              <Menu>
                <MenuTrigger>
                  <Key>{d("actions")}</Key>
                </MenuTrigger>
                <MenuContent>
                  <MenuItem icon={<Pencil aria-hidden />} note="E">
                    {d("edit")}
                  </MenuItem>
                  <MenuItem icon={<Copy aria-hidden />}>{d("copyLink")}</MenuItem>
                  <MenuItem icon={<Bot aria-hidden />} disabled>
                    {d("giveToAgent")}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem icon={<Trash2 aria-hidden />}>{d("delete")}</MenuItem>
                </MenuContent>
              </Menu>
              <SelectMenu
                aria-label={d("priority")}
                value="high"
                onValueChange={() => {}}
                options={priorities}
              />
              <Key onClick={() => setOpen(true)}>{d("openWindow")}</Key>
            </Sample>
            <Empty title={d("empty.title")} action={<Key size="sm">{d("clearFilters")}</Key>}>
              {d("empty.text")}
            </Empty>
          </Panel>

          <Panel id="long-text">
            <PanelHeader title={d("longText")} />
            <Prose>
              <h2>{d("prose.heading")}</h2>
              <p>
                {d("prose.before")} <strong>{d("prose.strong")}</strong>,{" "}
                <a href="#long-text">{d("prose.link")}</a> {d("prose.and")}{" "}
                <code>{d("prose.code")}</code>.
              </p>
              <ol>
                <li>{d("prose.step1")}</li>
                <li>{d("prose.step2")}</li>
              </ol>
              <blockquote>{d("prose.quote")}</blockquote>
              <pre>
                <code>npm run check</code>
              </pre>
              <table>
                <thead>
                  <tr>
                    <th>{d("prose.measure")}</th>
                    <th>{d("prose.beforeCol")}</th>
                    <th>{d("prose.afterCol")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{d("prose.startup")}</td>
                    <td>2.40 s</td>
                    <td>0.90 s</td>
                  </tr>
                </tbody>
              </table>
            </Prose>
          </Panel>
        </Grid>
      </Section>
    </AppShell>
  );
}

/**
 * The sign-in screen, built from the same components (the real one is a screen of its own). Its
 * main key turns the page to the demonstration, behind the wave.
 */
export function DemoSignIn() {
  useAppearanceFromAddress();
  const d = useDemoT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const turnPage = usePageTurn();
  return (
    <>
      <GateDots />
      <Gate title={d("signIn")} subtitle={d("signIn.text")}>
        <TextField
          label={d("email")}
          type="email"
          placeholder="you@nova.example"
          autoComplete="off"
        />
        <TextField
          label={d("password")}
          type="password"
          defaultValue="demo-password"
          autoComplete="off"
        />
        <MainActionKey
          className="mt-1.5 w-full"
          pendingLabel={d("signingIn")}
          successLabel={d("signedIn")}
          onAction={async (key) => {
            await wait(900);
            await turnPage(
              key,
              () => void navigate({ pathname: PATHS.demo, search: params.toString() }),
            );
          }}
        >
          {d("continue")}
        </MainActionKey>
        <Divider>{d("or")}</Divider>
        <Key size="lg" className="w-full">
          <KeyRound aria-hidden />
          {d("usePasskey")}
        </Key>
      </Gate>
    </>
  );
}
