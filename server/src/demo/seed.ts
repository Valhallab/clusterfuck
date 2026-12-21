import type { ActorKind, TicketState } from "#shared/common.ts";
import type { ProjectState } from "#shared/projects.ts";
import type { Actor } from "../auth/actor.ts";
import {
  addComment,
  addLink,
  answerRequest,
  askOwner,
  createActor,
  createLabel,
  createMilestone,
  createProject,
  createSpace,
  createTicket,
  updateProject,
  updateTicket,
} from "../core/index.ts";
import type { Db } from "../db/db.ts";
import {
  type DaysAgo,
  type DemoProject,
  type DemoTicket,
  LABELS,
  PEOPLE,
  type Person,
  PROJECTS,
  SPACES,
  TICKETS,
} from "./world.ts";

const DAY = 86_400_000;

/**
 * Whether nobody ever used this database; true as well before its tables exist. Every write has
 * an author, the creation of an account and an import included: no actor means nothing at all.
 */
export function isUnused(db: Db): boolean {
  return (
    !db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'actors'") ||
    !db.get("SELECT 1 FROM actors")
  );
}

type Step = { at: DaysAgo; run: () => void };

/**
 * Fills an unused database with the invented studio of `world.ts`, all or nothing. The past is
 * replayed in order through the business functions, as people and agents would have written it;
 * these date everything with `Date.now()`, so the clock of the process is moved meanwhile.
 */
export function seedDemo(db: Db, now = Date.now()): { tickets: number; projects: number } {
  const clock = Date.now;
  try {
    db.tx(() => {
      if (!isUnused(db)) throw new Error("The demonstration only fills an unused database.");
      for (const step of history(db, now)) {
        Date.now = () => Math.round(now - step.at * DAY);
        step.run();
      }
    });
  } finally {
    Date.now = clock;
  }
  return { tickets: TICKETS.length, projects: PROJECTS.length };
}

/** Every write of the demonstration, from the oldest to the latest. */
function history(db: Db, now: number): Step[] {
  const steps: Step[] = [];
  const add = (at: DaysAgo, run: () => void) => steps.push({ at, run });
  const actors = new Map<Person, Actor>();
  const projects = new Map<string, { key: string; milestones: Map<string, number> }>();
  const tickets = new Map<string, string>();

  const as = (person: Person, label?: string): Actor => ({
    ...known(actors, person),
    label: label ?? null,
  });
  const text = (s: string) => s.replace(/\{([a-z0-9-]+)\}/g, (_, ref) => known(tickets, ref));
  const day = (inDays: number | undefined) =>
    inDays === undefined ? undefined : new Date(now + inDays * DAY).toISOString().slice(0, 10);

  add(90, () => {
    for (const [person, { kind, name }] of Object.entries(PEOPLE) as [
      Person,
      { kind: ActorKind; name: string },
    ][])
      actors.set(person, {
        ...createActor(db, { kind, name }),
        label: null,
        canWrite: true,
        spaces: "all",
      });
    for (const space of SPACES) createSpace(db, as("camille"), space);
    for (const label of LABELS) createLabel(db, as("camille"), label);
  });

  const plan = (p: DemoProject) => {
    const key = () => known(projects, p.ref).key;
    add(p.opened, () => {
      const created = createProject(db, as("camille"), {
        space: p.space,
        otherSpaces: p.otherSpaces,
        name: p.name,
        summary: p.summary,
        content: p.content,
        priority: p.priority,
        targetDate: day(p.targetIn),
      });
      let detail = created;
      for (const m of p.milestones ?? [])
        detail = createMilestone(db, as("camille"), created.key, {
          name: m.name,
          description: m.description,
          targetDate: day(m.targetIn),
        });
      projects.set(p.ref, {
        key: created.key,
        milestones: new Map(detail.milestones.map((m) => [m.name, m.id])),
      });
    });
    for (const [state, at] of Object.entries(p.moves ?? {}) as [ProjectState, DaysAgo][])
      add(at, () => updateProject(db, as("camille"), key(), { state }));
    for (const c of p.comments ?? [])
      add(c.at, () => addComment(db, as(c.who, c.as), { project: key(), body: text(c.say) }));
  };

  const write = (t: DemoTicket) => {
    const key = () => known(tickets, t.ref);
    const author = t.by ?? "camille";
    const doer = t.doer ?? author;
    add(t.opened, () => {
      const project = t.project ? known(projects, t.project) : undefined;
      const { key } = createTicket(db, as(author), {
        space: t.space,
        title: t.title,
        description: text(t.text),
        agentNotes: t.notes,
        labels: t.labels,
        priority: t.priority,
        project: project?.key,
        milestone: project && t.milestone ? known(project.milestones, t.milestone) : undefined,
        parent: t.parent ? known(tickets, t.parent) : undefined,
        dueDate: day(t.dueIn),
      });
      tickets.set(t.ref, key);
    });
    // Links wait for both tickets, so they come right after the later one.
    const links = [
      ...(t.blockedBy ?? []).map((ref) => ["blocked_by", ref] as const),
      ...(t.relatedTo ?? []).map((ref) => ["related", ref] as const),
      ...(t.duplicateOf ? [["duplicate_of", t.duplicateOf] as const] : []),
    ];
    for (const [kind, ref] of links)
      add(t.opened, () => addLink(db, as(author), key(), { kind, target: known(tickets, ref) }));

    const moves = Object.entries(t.moves ?? {}) as [TicketState, DaysAgo][];
    moves.forEach(([state, at], i) => {
      const reviewed = state === "done" && moves[i - 1]?.[0] === "in_review";
      add(at, () => {
        // Whoever starts takes the ticket; what went through a review is closed by a person.
        const mover = reviewed || state === "todo" ? as("camille") : as(doer, t.as);
        const taken = { assignee: known(actors, doer).id, gitBranch: t.branch };
        updateTicket(db, mover, key(), { state, ...(state === "in_progress" && taken) });
      });
    });

    for (const e of t.talk ?? []) {
      if ("say" in e) {
        add(e.at, () => addComment(db, as(e.who, e.as), { ticket: key(), body: text(e.say) }));
        continue;
      }
      let id = 0;
      add(e.at, () => {
        id = askOwner(db, as(e.who, e.as), {
          ticket: key(),
          question: text(e.ask),
          choices: e.choices,
        }).id;
      });
      if (e.answer) {
        const { at, ...answer } = e.answer;
        add(at, () => answerRequest(db, as("camille"), id, answer));
      }
    }
  };

  PROJECTS.forEach(plan);
  TICKETS.forEach(write);
  // The sort is stable: what shares an instant keeps the order above.
  return steps.sort((a, b) => b.at - a.at);
}

function known<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Demonstration: "${key}" is used before it exists.`);
  return value;
}
