import { z } from "zod";
import { LIMITS, line } from "./common.ts";

const color = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "color like #4EA7FC")
  .transform((s) => s.toUpperCase());

export const Label = z.object({
  name: z.string(),
  description: z.string(),
  color: z.string(),
  ticketCount: z.number(),
});
export type Label = z.infer<typeof Label>;

export const LabelInput = z.strictObject({
  name: line(LIMITS.labelName),
  description: z.string().trim().max(LIMITS.labelDescription).default(""),
  color,
});
export type LabelInput = z.input<typeof LabelInput>;

export const UpdateLabelInput = z
  .strictObject({
    name: line(LIMITS.labelName),
    description: z.string().trim().max(LIMITS.labelDescription),
    color,
  })
  .partial();
export type UpdateLabelInput = z.input<typeof UpdateLabelInput>;
