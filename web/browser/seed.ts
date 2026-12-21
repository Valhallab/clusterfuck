/** Invented tickets, a project and an agent's questions, written through the server's routes. */
import { type App, client, type Owner } from "./support.ts";

type Keyed = { key: string };

export async function seed(app: App, { call }: Owner) {
  const post = <T = Keyed>(path: string, body: unknown) => call<T>("POST", `/api/v1${path}`, body);
  await post("/spaces", { key: "NV", name: "Nova" });
  await post("/spaces", { key: "LAB", name: "Nova Lab" });
  await post("/labels", { name: "Bug", color: "#EB5757" });
  await post("/labels", { name: "To decide", color: "#F2C94C" });
  const project = await post("/projects", {
    space: "NV",
    name: "Nova 1.0",
    summary: "The first public version.",
    content: "## Goal\n\nShip it. See NV-1.",
    state: "in_progress",
  });
  await post(`/projects/${project.key}/milestones`, { name: "Trial", description: "Ten players" });
  const main = await post("/tickets", {
    space: "NV",
    title: "The menu closes by itself",
    description: "Since **yesterday**.\n\n- [ ] find why\n\nSee NV-2. <img src=x onerror=alert(1)>",
    agentNotes: "`src/menu.ts`\nRun `npm test`.",
    state: "in_progress",
    priority: "urgent",
    project: project.key,
    labels: ["Bug"],
  });
  const other = await post("/tickets", {
    space: "NV",
    title: "Translate the sign-in page",
    state: "todo",
    priority: "low",
  });
  const child = await post("/tickets", {
    space: "NV",
    title: "Write the failing test",
    parent: main.key,
    project: project.key,
    state: "done",
  });
  const lab = await post("/tickets", { space: "LAB", title: "Measure the start time" });
  await post(`/tickets/${main.key}/links`, { kind: "blocks", target: other.key });
  await post(`/tickets/${main.key}/comments`, { body: "I see it too." });

  const { secret } = await call<{ secret: string }>("POST", "/auth/tokens", {
    name: "Build agent",
    canWrite: true,
    spaces: "all",
  });
  const agent = client(app.origin, {
    Authorization: `Bearer ${secret}`,
    "X-Actor-Label": "Menu fix",
  });
  await agent("POST", `/api/v1/tickets/${main.key}/comments`, { body: "Fixed on `fix/menu`." });
  const ask = (ticket: string, question: string, choices?: string[]) =>
    agent("POST", `/api/v1/tickets/${ticket}/requests`, {
      question,
      ...(choices ? { choices } : {}),
    });
  await ask(main.key, "Ship the fix **today**?", ["Yes, today", "Wait for Monday"]);
  await ask(other.key, "Which languages first?");
  return { project, main, other, child, lab, agent };
}
