import type { Context } from "hono";
import type { ServerModule } from "../../app.ts";
import { issueBootstrapLink } from "../../auth/accounts.ts";
import { checkOrigin } from "../../auth/actor.ts";
import { authConfig } from "../../auth/config.ts";
import { dummyHash } from "../../auth/password.ts";
import { registerAccount } from "./account.ts";
import { type AuthCtx, authCtx, createAuthState } from "./context.ts";
import { registerEnroll } from "./enroll.ts";
import { registerLogin } from "./login.ts";

/** Access routes under /auth: sign-in, enrollment, the owner's account and agent tokens. */
export const authModule: ServerModule = {
  name: "auth",
  register(app, deps) {
    const cfg = authConfig(deps.env);
    const state = createAuthState();
    void dummyHash(); // ready before the first unknown e-mail, so it costs no extra time
    app.use("/auth/*", async (c, next) => {
      // Every write under /auth comes from our own pages (CSRF, including login CSRF).
      checkOrigin(c, deps.env);
      await next();
    });
    const ctx = (c: Context): AuthCtx => authCtx(deps, cfg, state, c);
    registerLogin(app, ctx);
    registerEnroll(app, ctx);
    registerAccount(app, ctx);
  },
  start({ db, env }) {
    const cfg = authConfig(env);
    if (cfg.ephemeralSecret)
      console.warn(
        "AUTH_SECRET is not set: authenticator codes set up now stop working at the next restart. Set it to 32+ random characters (openssl rand -base64 32).",
      );
    if (env.NODE_ENV === "production" && !cfg.clientIpHeader)
      console.warn(
        "CLIENT_IP_HEADER is not set: behind a proxy, every visitor shares one address, and someone else's failed sign-ins slow yours down. Set it to the header your proxy writes (e.g. cf-connecting-ip).",
      );
    const link = issueBootstrapLink(db, cfg.origin);
    if (link)
      console.log(
        `No account yet. Create the owner account within 60 minutes (single use): ${link}`,
      );
  },
};
