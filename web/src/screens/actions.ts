/** What any screen can open: a new ticket, project, space or label. The frame provides it. */
import { createContext, useContext } from "react";

/** What a new ticket starts with, from the place it is created. */
export type NewTicketDefaults = { space?: string; project?: string; parent?: string };
export type Adding =
  | { what: "project"; space?: string }
  | { what: "space" }
  /** `onMade`: what the label is for (ticked on the ticket it was made from). */
  | { what: "label"; onMade?: (name: string) => void };
export type FrameActions = {
  create(defaults?: NewTicketDefaults): void;
  add(adding: Adding): void;
};

export const FrameContext = createContext<FrameActions>({ create() {}, add() {} });
export const useFrame = () => useContext(FrameContext);
