// A small invented Linear export (publisher "nova") covering every shape the importer handles.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const NV = { id: "team-nv", key: "NV", name: "Nova" };
const LAB = { id: "team-lab", key: "LAB", name: "Nova Lab" };
const author = { id: "user-1", type: "User", name: "Nova Owner" };
const url = (key: string) => `https://linear.app/nova/issue/${key}/some-slug`;
const tag = (key: string) => `<issue id="id-${key}" label="${key}" href="${url(key)}" />`;
const ref = (key: string) => ({ id: `id-${key}`, title: `Title ${key}`, identifier: key });
const state = (name: string, stateType: string, startedAt: string) => ({
  state: { id: `state-${name}`, name, stateType },
  startedAt,
});

function issue(key: string, over: Record<string, unknown>) {
  const team = key.startsWith("LAB") ? LAB : NV;
  return {
    id: `id-${key}`,
    identifier: key,
    title: `Title ${key}`,
    description: "",
    status: "Backlog",
    statusType: "backlog",
    priority: "Medium",
    team,
    project: null,
    projectMilestone: null,
    creator: author,
    assignee: null,
    delegate: null,
    dueDate: null,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-02T10:00:00.000Z",
    startedAt: null,
    completedAt: null,
    canceledAt: null,
    archivedAt: null,
    trashed: false,
    labels: [],
    parentIssue: null,
    relations: [],
    stateHistory: [state("Backlog", "backlog", "2026-11-01T10:00:00.000Z")],
    attachments: [],
    comments: [],
    url: url(key),
    gitBranchName: `nova/${key.toLowerCase()}`,
    ...over,
  };
}

const project = (id: string) => ({ id: `proj-${id}`, name: `Project ${id}` });

export function novaExport() {
  const issues = [
    issue("NV-1", {
      description: [
        `Depends on ${tag("NV-3")}, part of <project id="proj-2" label="Nova launch" href="https://linear.app/nova/project/nova-launch-abc" />.`,
        "Read the `<appid>` value; see [site](<https://example.com/a>) and [NV-4](<https://linear.app/nova/issue/NV-4/dup>).",
        "",
        ">>> Agent notes",
        "",
        `* Files: \`src/a.ts\`. After ${tag("NV-3")}.`,
        "",
        ">>>",
      ].join("\n"),
      priority: "High",
      labels: [{ id: "l-bug", name: "Bug" }],
      project: project("2"),
      projectMilestone: { id: "ms-1", name: "1. First" },
      relations: [
        { relationType: "blocks", direction: "outbound", issue: ref("NV-3") },
        { relationType: "related", direction: "outbound", issue: ref("LAB-1") },
        { relationType: "duplicate", direction: "inbound", issue: ref("NV-4") },
      ],
      comments: [
        {
          id: "c-1",
          body: `Linked to [NV-3](<${url("NV-3")}>) and [the other one](<${url("NV-4")}>).`,
          author,
          createdAt: "2026-11-03T10:00:00.000Z",
          updatedAt: "2026-11-03T10:00:00.000Z",
          replies: [],
        },
      ],
    }),
    issue("NV-3", {
      description: [
        "Body.",
        "",
        ">>> Agent notes",
        "* Note one.",
        ">>>",
        "",
        ">>> Scope update (2026-11-16)",
        "* Broader.",
        ">>>",
      ].join("\n"),
      status: "In Review",
      statusType: "started",
      startedAt: "2026-11-04T10:00:00.000Z",
      parentIssue: ref("NV-1"),
      relations: [{ relationType: "blockedBy", direction: "inbound", issue: ref("NV-1") }],
      stateHistory: [
        state("Backlog", "backlog", "2026-11-01T10:00:00.000Z"),
        state("In Progress", "started", "2026-11-04T10:00:00.000Z"),
        state("In Review", "started", "2026-11-05T10:00:00.000Z"),
      ],
    }),
    issue("NV-4", {
      status: "Duplicate",
      statusType: "duplicate",
      priority: "No priority",
      canceledAt: "2026-11-06T10:00:00.000Z",
      relations: [{ relationType: "duplicate", direction: "outbound", issue: ref("NV-1") }],
      stateHistory: [
        state("Backlog", "backlog", "2026-11-01T10:00:00.000Z"),
        state("Duplicate", "duplicate", "2026-11-06T10:00:00.000Z"),
      ],
    }),
    issue("LAB-1", {
      status: "Done",
      statusType: "completed",
      completedAt: "2026-11-07T10:00:00.000Z",
      archivedAt: "2026-11-20T10:00:00.000Z",
      labels: [{ id: "l-decide", name: "To decide" }],
      project: project("2"),
      relations: [
        { relationType: "related", direction: "inbound", issue: ref("NV-1") },
        // Only the archived side shows this link.
        { relationType: "blocks", direction: "outbound", issue: ref("NV-5") },
      ],
      attachments: [
        {
          id: "att-1",
          createdAt: "2026-11-07T10:00:00.000Z",
          title: "Video",
          subtitle: "Repro",
          url: "https://example.com/video",
        },
      ],
      stateHistory: [
        state("Backlog", "backlog", "2026-11-01T10:00:00.000Z"),
        state("Done", "completed", "2026-11-07T10:00:00.000Z"),
      ],
    }),
    issue("NV-5", {
      description: "Intro.\n\n>>> Agent notes\n* Note.\n>>>\n\nDone on 2026-11-16.",
      status: "Todo",
      statusType: "unstarted",
      dueDate: "2027-01-15",
      labels: [
        { id: "l-decide", name: "To decide" },
        { id: "l-feature", name: "Feature" },
      ],
      stateHistory: [state("Todo", "unstarted", "2026-11-01T10:00:00.000Z")],
    }),
    issue("NV-6", { description: "Text.\n\n>>> Agent notes\n* Never closed." }),
    issue("NV-7", { trashed: true }),
  ];
  const projects = [
    {
      id: "proj-2",
      identifier: "P-NV-2",
      name: "Nova launch",
      description: "Launch the Nova thing.",
      content: `Plan: ${tag("NV-1")} first.`,
      statusType: "started",
      status: { id: "s", name: "In Progress" },
      priority: "High",
      url: "https://linear.app/nova/project/nova-launch-abc",
      leadTeam: NV,
      teams: [NV, LAB],
      createdAt: "2026-10-30T10:00:00.000Z",
      updatedAt: "2026-11-02T10:00:00.000Z",
      startedAt: "2026-10-31T10:00:00.000Z",
      completedAt: null,
      canceledAt: null,
      archivedAt: null,
      trashed: false,
      startDate: "2026-10-31",
      targetDate: null,
      milestones: [
        { id: "ms-1", name: "1. First", description: `Start with ${tag("NV-1")}.`, status: "next" },
        { id: "ms-2", name: "2. Second", description: "", status: "unstarted" },
      ],
      comments: [
        {
          id: "pc-1",
          body: `Status: [NV-1](<${url("NV-1")}>) is next.`,
          author,
          createdAt: "2026-11-02T10:00:00.000Z",
          replies: [],
        },
      ],
    },
    {
      id: "proj-1",
      identifier: "P-LAB-1",
      name: "Lab work",
      description: "",
      content: "",
      statusType: "planned",
      priority: "No priority",
      url: "https://linear.app/nova/project/lab-work-def",
      leadTeam: LAB,
      teams: [LAB],
      createdAt: "2026-10-29T10:00:00.000Z",
      updatedAt: "2026-10-29T10:00:00.000Z",
      milestones: [],
      comments: [],
    },
  ];
  const labels = [
    {
      id: "l-decide",
      name: "To decide",
      description: "Waits for the owner",
      color: "#F2C94C",
      isGroup: false,
    },
    { id: "l-bug", name: "Bug", color: "#EB5757", isGroup: false },
    {
      id: "l-feature",
      name: "Feature",
      description: "New things",
      color: "#bb87fc",
      isGroup: false,
    },
    { id: "l-group", name: "Areas", color: "#000000", isGroup: true },
  ];
  return { issues, projects, labels };
}

/** Writes the export as Linear-shaped files in `dir` (one issues page) and returns `dir`. */
export function writeNovaExport(dir: string, data = novaExport()): string {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const page = (n: number) => ({ totalCount: n, page: { offset: 0, count: n } });
  writeFileSync(
    join(dir, "issues-000.json"),
    JSON.stringify({ ...page(data.issues.length), issues: data.issues }),
  );
  writeFileSync(
    join(dir, "projects.json"),
    JSON.stringify({ ...page(data.projects.length), projects: data.projects }),
  );
  writeFileSync(
    join(dir, "labels.json"),
    JSON.stringify({ ...page(data.labels.length), labels: data.labels }),
  );
  return dir;
}
