import { z } from "zod";
import { Comment } from "./comments.ts";
import { Day, Id, LIMITS, line, markdown, Priority, SpaceKey } from "./common.ts";

export const ProjectState = z.enum(["planned", "in_progress", "completed", "canceled"]);
export type ProjectState = z.infer<typeof ProjectState>;

/** Finished tickets over tickets not canceled nor duplicate, computed on read. */
export const Progress = z.object({ done: z.number(), total: z.number() });
export type Progress = z.infer<typeof Progress>;

export const ProjectSummary = z.object({
  key: z.string(),
  name: z.string(),
  summary: z.string(),
  state: ProjectState,
  priority: Priority,
  space: z.string(),
  spaces: z.array(z.string()),
  startDate: z.string().nullable(),
  targetDate: z.string().nullable(),
  progress: Progress,
  updatedAt: z.string(),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;

export const Milestone = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  order: z.number(),
  targetDate: z.string().nullable(),
  progress: Progress,
});
export type Milestone = z.infer<typeof Milestone>;

export const ProjectDetail = ProjectSummary.extend({
  content: z.string(),
  milestones: z.array(Milestone),
  comments: z.array(Comment),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  canceledAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});
export type ProjectDetail = z.infer<typeof ProjectDetail>;

const projectFields = {
  name: line(LIMITS.projectName),
  summary: z.string().trim().max(LIMITS.projectSummary),
  content: markdown(LIMITS.markdown),
  state: ProjectState,
  priority: Priority,
  /** Other spaces covered besides the main one. */
  otherSpaces: z.array(SpaceKey).max(20),
  startDate: Day.nullable(),
  targetDate: Day.nullable(),
};

export const CreateProjectInput = z.strictObject({
  space: SpaceKey,
  name: projectFields.name,
  summary: projectFields.summary.default(""),
  content: projectFields.content.default(""),
  state: projectFields.state.default("planned"),
  priority: projectFields.priority.default("none"),
  otherSpaces: projectFields.otherSpaces.default([]),
  startDate: Day.optional(),
  targetDate: Day.optional(),
});
export type CreateProjectInput = z.input<typeof CreateProjectInput>;

export const UpdateProjectInput = z
  .strictObject({ ...projectFields, archived: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "nothing to change: give at least one field");
export type UpdateProjectInput = z.input<typeof UpdateProjectInput>;

export const ProjectListQuery = z.strictObject({
  space: z.array(SpaceKey).max(20).optional(),
  state: z.array(ProjectState).min(1).optional(),
  includeArchived: z.boolean().default(false),
});
export type ProjectListQuery = z.input<typeof ProjectListQuery>;

export const MilestoneInput = z.strictObject({
  name: line(LIMITS.milestoneName),
  description: z.string().trim().max(LIMITS.milestoneDescription).default(""),
  order: z.number().int().min(0).max(10_000).optional(),
  targetDate: Day.optional(),
});
export type MilestoneInput = z.input<typeof MilestoneInput>;

export const UpdateMilestoneInput = z
  .strictObject({
    name: line(LIMITS.milestoneName),
    description: z.string().trim().max(LIMITS.milestoneDescription),
    order: z.number().int().min(0).max(10_000),
    targetDate: Day.nullable(),
  })
  .partial();
export type UpdateMilestoneInput = z.input<typeof UpdateMilestoneInput>;
