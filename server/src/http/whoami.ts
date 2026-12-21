import type { ServerModule } from "../app.ts";
import { requireActor } from "../auth/actor.ts";

/** Proof route behind the access seam: who am I, with which rights. */
export const whoamiModule: ServerModule = {
  name: "whoami",
  register(app, deps) {
    app.get("/api/v1/whoami", requireActor(deps, "read"), (c) => {
      const { id, kind, name, label, canWrite, spaces } = c.get("actor");
      return c.json({ id, kind, name, label, canWrite, spaces });
    });
  },
};
