// Invented data for the demonstration page: the fictitious publisher "nova".
import type { Priority, TicketState } from "#shared/common.ts";
import { useDictionaries } from "@/i18n/index.ts";
import type { DotColumn } from "@/ui/index.ts";
import { type DemoKey, en } from "./en.ts";
import { fr } from "./fr.ts";

/** Texts of the demonstration page in the current language. */
const DEMO_MESSAGES = { en, fr };

/** The texts of the demonstration pages in the current language. */
export function useDemoT() {
  return useDictionaries<DemoKey>(DEMO_MESSAGES);
}

export const LABELS = {
  bug: { name: "Bug", color: "#E0474C" },
  security: { name: "label.security", color: "#8E7CFF" },
  feature: { name: "Feature", color: "#3F83F0" },
  improvement: { name: "Improvement", color: "#2BA862" },
  ops: { name: "label.ops", color: "#D99A00" },
  decide: { name: "toDecide", color: "#FF8B3D" },
} as const;
export type DemoLabel = (typeof LABELS)[keyof typeof LABELS];

export type DemoTicket = {
  id: string;
  state: TicketState;
  priority: Priority;
  labels: readonly DemoLabel[];
  meta?: string;
  who?: "bot" | "me";
  /** Day and month of the last change. */
  when: readonly [day: number, month: number];
};

export const TICKETS: readonly DemoTicket[] = [
  {
    id: "NV-41",
    state: "in_progress",
    priority: "urgent",
    labels: [LABELS.bug],
    who: "bot",
    when: [1, 12],
  },
  {
    id: "NV-38",
    state: "in_review",
    priority: "high",
    labels: [LABELS.improvement],
    who: "me",
    when: [28, 11],
  },
  { id: "NV-22", state: "todo", priority: "high", labels: [LABELS.security], when: [26, 10] },
  {
    id: "NV-40",
    state: "backlog",
    priority: "high",
    labels: [LABELS.feature],
    who: "bot",
    when: [16, 12],
  },
  {
    id: "NV-39",
    state: "backlog",
    priority: "medium",
    labels: [LABELS.bug],
    meta: "Nova 1.0",
    when: [16, 12],
  },
  { id: "LAB-7", state: "backlog", priority: "low", labels: [LABELS.ops], when: [5, 11] },
  {
    id: "NV-12",
    state: "backlog",
    priority: "none",
    labels: [LABELS.decide],
    who: "me",
    when: [26, 10],
  },
  {
    id: "NV-31",
    state: "done",
    priority: "medium",
    labels: [LABELS.feature],
    meta: "Nova 1.0",
    when: [12, 11],
  },
  { id: "NV-17", state: "canceled", priority: "low", labels: [], when: [2, 11] },
  { id: "NV-19", state: "duplicate", priority: "medium", labels: [LABELS.bug], when: [3, 11] },
];

export const PROJECTS: readonly { name: string; spaces: string; percent: number }[] = [
  { name: "Nova 1.0", spaces: "NV", percent: 94 },
  { name: "project.library", spaces: "NV", percent: 91 },
  { name: "project.bench", spaces: "NV, LAB", percent: 58 },
  { name: "Nova Web", spaces: "NV, LAB", percent: 0 },
];

const CLOSED = [
  2, 1, 0, 3, 4, 2, 0, 0, 1, 5, 3, 2, 6, 1, 0, 2, 3, 7, 4, 2, 1, 0, 3, 5, 8, 6, 2, 1, 4, 3,
];
const OPENED = [
  1, 2, 0, 1, 2, 3, 0, 0, 2, 1, 1, 3, 2, 0, 0, 1, 4, 2, 1, 1, 0, 0, 2, 1, 2, 3, 1, 0, 1, 2,
];
export const DAYS: readonly DotColumn[] = CLOSED.map((solid, i) => ({
  solid,
  ring: OPENED[i] ?? 0,
}));
export const CLOSED_TOTAL = CLOSED.reduce((a, b) => a + b, 0);
export const OPENED_TOTAL = OPENED.reduce((a, b) => a + b, 0);

export const BRANCH = "fix/nv-41-long-lists";
export const SAMPLE_FILE = "lists/thousand.json";
