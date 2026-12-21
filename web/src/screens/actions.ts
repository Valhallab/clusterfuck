/** What any screen can open: a new ticket. The frame provides it. */
import { createContext, useContext } from "react";

/** What a new ticket starts with, from the place it is created. */
export type NewTicketDefaults = { space?: string; project?: string; parent?: string };
export type FrameActions = {
  create(defaults?: NewTicketDefaults): void;
};

export const FrameContext = createContext<FrameActions>({ create() {} });
export const useFrame = () => useContext(FrameContext);
