import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { PRIORITIES, TICKET_STATES } from "#shared/common.ts";
import Demo, { DemoSignIn } from "@/demo/demo.tsx";
import { MESSAGES } from "@/i18n/index.ts";
import { AppShell } from "@/shell/app-shell.tsx";
import { ACCENT_PRESETS } from "@/styles/accent.ts";
import {
  AccentFields,
  ActionKey,
  Activity,
  ActivityEvent,
  ActivityNote,
  Avatar,
  BotBadge,
  Brand,
  CheckBox,
  Chip,
  ContextArea,
  Count,
  Crumbs,
  Dialog,
  Divider,
  DocTitle,
  DotBar,
  DotMatrix,
  dotHeights,
  Empty,
  Facts,
  Field,
  Figure,
  Fold,
  Gate,
  Grid,
  GroupHeader,
  HueSlider,
  Kbd,
  Key,
  LanguageField,
  Led,
  Legend,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  NeedCard,
  NeedList,
  PageHead,
  Panel,
  PanelHeader,
  Percent,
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
  SearchTrigger,
  Segmented,
  SelectMenu,
  StateGlyph,
  Strip,
  Swatches,
  Switch,
  Tag,
  TextArea,
  TextField,
  ThemeField,
  TicketRow,
  TokenRow,
  Toolbar,
  Tooltip,
} from "./index.ts";

const html = (element: ReactElement) => renderToStaticMarkup(element);
const nothing = () => {};

test("keys: a button by default, three faces, three sizes, the disabled state", () => {
  const plain = html(<Key>Open</Key>);
  assert.match(plain, /^<button type="button"/);
  assert.match(plain, />Open<\/button>$/);
  const faces = (["plain", "primary", "dark"] as const).map((variant) =>
    html(<Key variant={variant}>x</Key>),
  );
  assert.equal(new Set(faces).size, 3);
  const sizes = (["sm", "md", "lg"] as const).map((size) => html(<Key size={size}>x</Key>));
  assert.equal(new Set(sizes).size, 3);
  assert.match(html(<Key disabled>x</Key>), /disabled=""/);
  assert.match(html(<Key type="submit">x</Key>), /type="submit"/);
});

test("keys: an icon-only key keeps its accessible name, a link can take the look", () => {
  assert.match(html(<Key iconOnly aria-label="Edit" />), /aria-label="Edit"/);
  const link = html(
    <Key asChild>
      <a href="/tickets">Tickets</a>
    </Key>,
  );
  assert.match(link, /^<a /);
  assert.match(link, /href="\/tickets"/);
  assert.doesNotMatch(link, /<button/);
});

test("action key: a button with a live region for its states", () => {
  const markup = html(
    <ActionKey onAction={nothing} pendingLabel="Saving" successLabel="Saved">
      Save
    </ActionKey>,
  );
  assert.match(markup, /^<button type="button"/);
  assert.match(markup, /role="status"/);
  assert.match(markup, /Save/);
  assert.doesNotMatch(markup, /aria-busy="true"/);
  assert.match(html(<ActionKey onAction={nothing} disabled />), /disabled=""/);
});

test("segments: one named group, the current choice checked", () => {
  const markup = html(
    <Segmented
      aria-label="Period"
      value="30"
      onValueChange={nothing}
      options={[
        { value: "7", label: "7 days" },
        { value: "30", label: "30 days" },
      ]}
    />,
  );
  assert.match(markup, /aria-label="Period"/);
  assert.equal(markup.match(/role="radio"/g)?.length, 2);
  assert.equal(markup.match(/aria-checked="true"/g)?.length, 1);
  assert.match(markup, /aria-checked="true"[^>]*>30 days/);
});

test("state glyphs: one per state, each with its own shape and its name", () => {
  const shapes = new Set<string>();
  for (const state of TICKET_STATES) {
    const markup = html(<StateGlyph state={state} />);
    assert.match(markup, /role="img"/, state);
    assert.ok(markup.includes(`<title>${MESSAGES.en[`state.${state}`]}</title>`), state);
    // The shape without its colours and name: no two states may share it.
    shapes.add(
      markup
        .replace(/class="[^"]*"/g, "")
        .replace(/<title>.*?<\/title>/, "")
        .replace(/data-state="[^"]*"/, ""),
    );
  }
  assert.equal(shapes.size, TICKET_STATES.length);
  assert.match(html(<StateGlyph state="done" decorative />), /aria-hidden="true"/);
});

test("priority glyphs: one per priority, each with its own shape and its name", () => {
  const shapes = new Set<string>();
  for (const priority of PRIORITIES) {
    const markup = html(<PriorityGlyph priority={priority} />);
    assert.match(markup, /role="img"/, priority);
    assert.ok(markup.includes(MESSAGES.en[`priority.${priority}`].toLowerCase()), priority);
    shapes.add(markup.replace(/<title>.*?<\/title>/, "").replace(/data-priority="[^"]*"/, ""));
  }
  assert.equal(shapes.size, PRIORITIES.length);
});

test("marks: label, chip, count, light, avatar, agent badge, keyboard key", () => {
  assert.match(html(<Tag color="#E5484D">Bug</Tag>), /Bug/);
  assert.match(html(<Tag>Plain</Tag>), /Plain/);
  assert.match(html(<Chip>read</Chip>), /read/);
  assert.notEqual(html(<Count>3</Count>), html(<Count hot>3</Count>));
  assert.match(html(<Led state="live" label="Active" />), /Active/);
  assert.equal(
    new Set([html(<Led />), html(<Led state="live" />), html(<Led state="work" />)]).size,
    3,
  );
  assert.match(html(<Avatar initials="CR" label="Camille R." />), /Camille R\./);
  assert.match(html(<BotBadge label="Agent" />), /Agent/);
  assert.match(html(<Kbd>Ctrl K</Kbd>), /^<kbd/);
});

test("display: the value is real text, named for assistive technology", () => {
  const markup = html(<Figure value={81} label="Closed tickets" caption="12 more" />);
  assert.match(markup, /Closed tickets/);
  assert.match(markup, /<\/span>81</);
  assert.match(markup, /12 more/);
});

test("readout bricks: figures, legend and their layout", () => {
  const facts = html(<Facts items={[{ label: "Open", value: 59 }]} />);
  assert.match(facts, /<dt[^>]*>Open<\/dt>/);
  assert.match(facts, /<dd[^>]*>59<\/dd>/);
  const legend = html(
    <Legend
      items={[
        { label: "Closed", mark: "solid" },
        { label: "Active", mark: "live" },
      ]}
    />,
  );
  assert.match(legend, /class="dot dot-solid"><\/i>Closed/, "the dot of the chart itself");
  assert.match(legend, /led-live.*Active/);
  assert.match(
    html(
      <Readout display={<i>a</i>} facts={<i>b</i>}>
        <i>c</i>
      </Readout>,
    ),
    /<i>a<\/i>.*<i>b<\/i>.*<i>c<\/i>/s,
  );
});

test("dot matrix: a text summary, values scaled to the rows", () => {
  const markup = html(
    <DotMatrix columns={[{ solid: 2, ring: 1 }, { solid: 0 }]} summary="2 closed, 1 opened" />,
  );
  assert.match(markup, /2 closed, 1 opened/);
  assert.deepEqual(dotHeights({ solid: 2, ring: 1 }, 12, 3), { solid: 2, ring: 1 });
  assert.deepEqual(dotHeights({ solid: 0 }, 12, 3), { solid: 0, ring: 0 });
  const tall = dotHeights({ solid: 40, ring: 20 }, 12, 60);
  assert.ok(tall.solid + tall.ring <= 12);
  assert.ok(tall.solid > tall.ring);
  assert.equal(dotHeights({ solid: 1 }, 12, 60).solid, 1, "a non-zero value keeps one dot");
});

test("bar of dots: one element with its value, full only when finished, empty only when untouched", () => {
  const markup = html(<DotBar value={58} label="Progress of Nova 1.0" />);
  assert.match(markup, /^<span[^>]*><\/span>$/);
  assert.match(markup, /role="progressbar"/);
  assert.match(markup, /aria-valuenow="58"/);
  assert.match(markup, /aria-label="Progress of Nova 1.0"/);
  // Between the two ends, whole columns: at least one lit, at least one left.
  const lit = (value: number) =>
    /--lit:([^;"]*)/.exec(html(<DotBar value={value} label="x" />))?.[1];
  assert.equal(
    lit(58),
    "clamp(var(--pitch), round(nearest, 58%, var(--pitch)), 100% - var(--pitch))",
  );
  assert.match(lit(0.6) ?? "", /^clamp\(.* 1%, /);
  assert.match(lit(99.4) ?? "", /^clamp\(.* 99%, /);
  assert.equal(lit(0), "0px");
  assert.equal(lit(100), "100%");
  assert.match(html(<DotBar value={140} label="x" />), /aria-valuenow="100"/);
  assert.match(html(<DotBar value={-3} label="x" />), /aria-valuenow="0"/);
  assert.match(html(<Percent value={58} />), /58/);
});

test("rows: a ticket line is one link with its identifier, state and priority", () => {
  const markup = html(
    <Rows>
      <GroupHeader mark={<StateGlyph state="todo" decorative />} count={1}>
        Todo
      </GroupHeader>
      <TicketRow
        id="NV-22"
        title="Sign-in code"
        state="todo"
        priority="high"
        labels={[{ name: "Security", color: "#8E7CFF" }]}
        meta="Nova 1.0"
        who={<BotBadge />}
        when="26 Oct"
        link={<a href="/tickets/NV-22" />}
      />
    </Rows>,
  );
  assert.match(markup, /<h3[^>]*>.*Todo/s);
  assert.match(markup, /<a href="\/tickets\/NV-22" class="[^"]*row/);
  for (const text of ["NV-22", "Sign-in code", "Security", "Nova 1.0", "26 Oct"])
    assert.ok(markup.includes(text), text);
  assert.match(markup, /data-state="todo"/);
  assert.match(markup, /data-priority="high"/);
  assert.match(
    html(<TicketRow id="NV-1" title="t" state="done" priority="none" when="1 Dec" />),
    /^<div/,
  );
});

test("rows: with a box and a key, the link is the middle of the line", () => {
  const markup = html(
    <TicketRow
      id="NV-22"
      title="Sign-in code"
      state="todo"
      priority="high"
      when="26 Oct"
      link={<a href="/tickets/NV-22" />}
      before={<CheckBox aria-label="Select NV-22" checked onCheckedChange={nothing} />}
      after={<Key size="sm" iconOnly aria-label="Change NV-22" />}
    />,
  );
  assert.match(markup, /^<div class="[^"]*\brow\b[^"]*">/);
  const [before = "", link = "", after = ""] = markup.split(
    /<a href="\/tickets\/NV-22"[^>]*>|<\/a>/,
  );
  assert.match(before, /<input[^>]*type="checkbox"/);
  assert.match(before, /aria-label="Select NV-22"/);
  assert.match(before, /checked=""/);
  for (const text of ["NV-22", "Sign-in code", "26 Oct"]) assert.ok(link.includes(text), text);
  assert.doesNotMatch(link, /<input|<button/, "nothing to press inside the link");
  assert.match(after, /^<button[^>]*aria-label="Change NV-22"/);
  assert.doesNotMatch(
    html(<CheckBox aria-label="All" checked={false} mixed onCheckedChange={nothing} />),
    /checked=""/,
  );
});

test("rows: project and token lines", () => {
  const project = html(<ProjectRow name="Nova 1.0" spaces="NV" percent={94} />);
  assert.match(project, /Nova 1\.0/);
  assert.match(project, /aria-valuenow="94"/);
  const token = html(
    <TokenRow
      name="Read only"
      scope="read"
      spaces="Nova"
      lastUsed="never"
      action={<Key>Revoke</Key>}
    />,
  );
  for (const text of ["Read only", "read", "Nova", "never", "Revoke"])
    assert.ok(token.includes(text), text);
});

test("cards: need card, strip and fold", () => {
  const card = html(
    <NeedList>
      <NeedCard id="NV-12" when="2 h ago" title="Shuffle first?" link={<a href="/tickets/NV-12" />}>
        Half of the testers turn it on.
      </NeedCard>
    </NeedList>,
  );
  for (const text of [
    "NV-12",
    "2 h ago",
    "Shuffle first?",
    "Half of the testers turn it on.",
    'href="/tickets/NV-12"',
  ])
    assert.ok(card.includes(text), text);
  assert.match(html(<Strip action={<Key>Open</Key>}>Waiting</Strip>), /Waiting.*Open/s);
  const fold = html(
    <Fold title="Agent notes" note="4 lines">
      Body
    </Fold>,
  );
  assert.match(fold, /^<details/);
  assert.match(fold, /<summary[^>]*>.*Agent notes.*4 lines/s);
});

test("fields: every input has a label; an error is announced with the field", () => {
  const field = html(<TextField label="Token name" hint="60 characters at most." />);
  const id = field.match(/<input[^>]* id="([^"]+)"/)?.[1];
  assert.ok(id);
  assert.ok(field.includes(`for="${id}"`));
  assert.match(field, /aria-describedby="[^"]+"/);
  const wrong = html(<TextField label="Code" error="2 digits are missing." />);
  assert.match(wrong, /aria-invalid="true"/);
  assert.match(wrong, /2 digits are missing\./);
  const area = html(<TextArea label="Description" />);
  assert.match(area, /<textarea/);
  assert.match(area, /<label[^>]*>Description/);
  assert.match(html(<SearchField label="Filter" />), /aria-label="Filter"|<label[^>]*>.*Filter/s);
  assert.match(html(<SearchTrigger shortcut="Ctrl K" onClick={nothing} />), /^<button/);
  assert.match(
    html(
      <Field label="Passkey" hint="Added today">
        <Key>Remove</Key>
      </Field>,
    ),
    /Passkey.*Added today.*Remove/s,
  );
});

test("switch, swatches and hue slider expose their role and state", () => {
  assert.match(
    html(<Switch aria-label="Code" defaultChecked />),
    /role="switch"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="switch"/,
  );
  assert.match(html(<Switch aria-label="Code" disabled />), /disabled=""/);
  const swatches = html(
    <Swatches
      aria-label="Accent colour"
      value={ACCENT_PRESETS[1].color}
      onValueChange={nothing}
      options={ACCENT_PRESETS.map((preset) => ({ color: preset.color, label: preset.id }))}
    />,
  );
  assert.equal(swatches.match(/role="radio"/g)?.length, ACCENT_PRESETS.length);
  assert.equal(swatches.match(/aria-checked="true"/g)?.length, 1);
  for (const preset of ACCENT_PRESETS) assert.ok(swatches.includes(`aria-label="${preset.id}"`));
  const slider = html(<HueSlider aria-label="Your colour" value={0.25} onValueChange={nothing} />);
  assert.match(slider, /role="slider"/);
  assert.match(slider, /aria-label="Your colour"/);
});

test("appearance settings: theme, accent and language choices", () => {
  const markup = html(
    <>
      <ThemeField />
      <AccentFields />
      <LanguageField />
    </>,
  );
  for (const key of ["appearance.theme", "appearance.accent", "appearance.language"] as const)
    assert.ok(markup.includes(MESSAGES.en[key]), key);
  assert.ok(markup.includes("English") && markup.includes("Français"));
  assert.equal(markup.match(/role="slider"/g)?.length, 1);
});

test("dialog: the browser's own modal element, named by its title", () => {
  const markup = html(
    <Dialog
      open={false}
      onOpenChange={nothing}
      title="Create a token"
      description="Shown once."
      footer={<Key>Cancel</Key>}
    >
      <TextField label="Name" />
    </Dialog>,
  );
  assert.match(markup, /^<dialog/);
  const id = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(id && markup.includes(`id="${id}"`));
  assert.match(markup, /aria-describedby="[^"]+"/);
  assert.ok(markup.includes(MESSAGES.en["action.close"]));
});

test("menus and tooltip: the trigger stays a plain key", () => {
  const menu = html(
    <Menu>
      <MenuTrigger>
        <Key>Actions</Key>
      </MenuTrigger>
      <MenuContent>
        <MenuItem>Edit</MenuItem>
      </MenuContent>
    </Menu>,
  );
  assert.match(menu, /^<button/);
  assert.match(menu, /aria-haspopup="menu"/);
  assert.match(menu, /aria-expanded="false"/);
  assert.doesNotMatch(menu, /Edit/, "closed: no content in the page");
  const select = html(
    <SelectMenu
      aria-label="Priority"
      value="high"
      onValueChange={nothing}
      options={[
        { value: "low", label: "Low" },
        { value: "high", label: "High" },
      ]}
    />,
  );
  assert.match(select, /Priority: <\/span>.*High/s, "named by the choice, then its value");
  assert.match(select, /Priority/);
  const area = html(
    <ContextArea menu={<MenuItem>Edit</MenuItem>}>
      <div>Row</div>
    </ContextArea>,
  );
  assert.match(
    area,
    /^<div[^>]*>Row<\/div>$/,
    "the area is its child, the menu is not in the page",
  );
  const tip = html(
    <Tooltip label="Edit">
      <Key iconOnly aria-label="Edit" />
    </Tooltip>,
  );
  assert.match(tip, /^<button/);
});

test("ticket bricks: properties, activity, reply, breadcrumb, quick chips", () => {
  const props = html(
    <PropList>
      <Prop label="Status">In progress</Prop>
      <Prop label="Project" empty>
        None
      </Prop>
    </PropList>,
  );
  assert.match(props, /^<dl/);
  assert.match(props, /<dt[^>]*>Status<\/dt>/);
  const activity = html(
    <Activity>
      <ActivityNote>Created</ActivityNote>
      <ActivityEvent who={<BotBadge />} name="Agent" when="1 Dec">
        Fix ready
      </ActivityEvent>
    </Activity>,
  );
  for (const text of ["Created", "Agent", "1 Dec", "Fix ready"]) assert.ok(activity.includes(text));
  const reply = html(<ReplyBox value="" onValueChange={nothing} onSubmit={nothing} />);
  assert.ok(reply.includes(MESSAGES.en["comment.write"]));
  assert.match(reply, /disabled=""/, "nothing to send yet");
  assert.doesNotMatch(
    html(<ReplyBox value="Hello" onValueChange={nothing} onSubmit={nothing} />),
    /<button[^>]*disabled=""/,
  );
  const crumbs = html(<Crumbs items={["Nova", "NV-41"]} />);
  assert.match(crumbs, /^<nav/);
  assert.ok(crumbs.includes(`aria-label="${MESSAGES.en["crumbs.label"]}"`));
  assert.match(crumbs, /aria-current="page"[^>]*>NV-41/);
  assert.match(
    html(
      <QuickChips>
        <QuickChip>Urgent</QuickChip>
      </QuickChips>,
    ),
    /Urgent/,
  );
});

test("page bricks: head, toolbar, empty state, gate, divider, brand, long text", () => {
  assert.match(
    html(
      <PageHead title="Tickets" subtitle="59 open">
        <Key>New</Key>
      </PageHead>,
    ),
    /<h1[^>]*>Tickets<\/h1>.*59 open.*New/s,
  );
  assert.match(
    html(
      <Toolbar>
        <Key>Status</Key>
      </Toolbar>,
    ),
    /Status/,
  );
  assert.match(
    html(
      <Empty title="No ticket" action={<Key>Clear</Key>}>
        Remove a filter.
      </Empty>,
    ),
    /No ticket.*Remove a filter\..*Clear/s,
  );
  const gate = html(
    <Gate title="Sign in" subtitle="Your account">
      <TextField label="Email" />
    </Gate>,
  );
  assert.match(gate, /<main/);
  assert.match(gate, /<h1[^>]*>Sign in<\/h1>/);
  // The theme can be chosen before signing in: three keys, named for who cannot see a picture.
  assert.match(gate, /role="radiogroup"[^>]*aria-label="Theme"/);
  assert.deepEqual(
    [...gate.matchAll(/role="radio"[^>]*aria-label="([^"]+)"/g)].map((key) => key[1]),
    ["Light", "Dark", "System"],
  );
  assert.match(html(<Divider>or</Divider>), /or/);
  assert.match(html(<Brand organisation="Nova" />), /Nova/);
  assert.match(
    html(
      <Panel>
        <PanelHeader title="Projects" aside={<Chip>4</Chip>}>
          <Key>All</Key>
        </PanelHeader>
      </Panel>,
    ),
    /<h2[^>]*>Projects<\/h2>/,
  );
  assert.equal(
    new Set(
      (["overview", "two", "ticket", "halves"] as const).map((layout) =>
        html(<Grid layout={layout} />),
      ),
    ).size,
    4,
  );
  assert.match(
    html(
      <Prose>
        <p>Text</p>
      </Prose>,
    ),
    /class="[^"]*prose/,
  );
  assert.match(html(<DocTitle>Title</DocTitle>), /<h1[^>]*>Title<\/h1>/);
});

test("app shell: landmarks, a skip link and the five phone tabs", () => {
  const markup = html(
    <MemoryRouter initialEntries={["/tickets"]}>
      <AppShell counts={{ "/inbox": 3 }} hot={["/inbox"]} organisation="Nova">
        <p>Screen</p>
      </AppShell>
    </MemoryRouter>,
  );
  assert.match(markup, /<a[^>]*href="#main"/);
  assert.match(markup, /<main[^>]*id="main"/);
  assert.ok(markup.match(/<nav/g)?.length);
  for (const key of [
    "nav.overview",
    "nav.inbox",
    "nav.tickets",
    "nav.projects",
    "nav.settings",
  ] as const)
    assert.ok(markup.includes(MESSAGES.en[key]), key);
  assert.match(
    markup,
    /aria-current="page"[^>]*href="\/tickets"|href="\/tickets"[^>]*aria-current="page"/,
  );
  assert.match(markup, /Screen/);
});

test("demonstration pages render every brick, with no emoji and no class an ad blocker would hide", () => {
  for (const page of [<Demo key="demo" />, <DemoSignIn key="sign-in" />]) {
    const markup = html(<MemoryRouter initialEntries={["/demo"]}>{page}</MemoryRouter>);
    assert.doesNotMatch(markup, /\p{Extended_Pictographic}/u);
    const names = [...markup.matchAll(/(?:class|id)="([^"]*)"/g)].flatMap((m) =>
      (m[1] ?? "").split(/\s+/),
    );
    const blocked = names.filter((name) =>
      /(^|[-_])(ads?|advert\w*|banner|sponsor\w*|popup|cookie\w*|promo)([-_]|$)/i.test(name),
    );
    assert.deepEqual(blocked, []);
    for (const state of TICKET_STATES)
      if (page.key === "demo") assert.ok(markup.includes(`data-state="${state}"`), state);
  }
});
