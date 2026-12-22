import { ArrowLeft, LifeBuoy, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import type { SecondFactor, SessionState, SignedIn } from "#shared/auth.ts";
import { useT } from "@/i18n/index.ts";
import { ApiError, api } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { errorText } from "@/lib/errors.ts";
import { notify } from "@/lib/notices.ts";
import { queryClient } from "@/lib/query.ts";
import { enter, forgetData, sessionQuery, useSession } from "@/lib/session.ts";
import { safeNext } from "@/lib/url.ts";
import { passkeysSupported } from "@/lib/webauthn.ts";
import { readAhead } from "@/routes.tsx";
import { PATHS } from "@/shell/nav.ts";
import { Divider, Gate, GateDots, Key, MainActionKey, TextField, usePageTurn } from "@/ui/index.ts";
import { CodeField } from "./code-field.tsx";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { Notices } from "./notices.tsx";
import { SessionProblem, useTitle } from "./parts.tsx";
import { PasskeyKey, passkeyAnswer } from "./passkey-key.tsx";
import { PasswordField } from "./password-field.tsx";

/** The first step of two, or back to the start: the same screen, no page turn. */
const step = (session: SessionState) => queryClient.setQueryData(sessionQuery.queryKey, session);

/** Signs in with a passkey alone, or as the second step after the password. */
const PASSKEY = { options: "/auth/passkey/options", path: "/auth/passkey/login" } as const;

/**
 * Opens the application behind the wave that leaves the key, once what its first page shows has
 * been read.
 */
function useEntry() {
  const turnPage = usePageTurn();
  const [params] = useSearchParams();
  return (key: HTMLButtonElement, session: SignedIn) =>
    turnPage(
      key,
      () => enter(session),
      () => readAhead(safeNext(params.get("next"))),
    );
}

function PasskeySignIn({ onError }: { onError: (error: unknown) => void }) {
  const open = useEntry();
  return (
    <PasskeyKey<SignedIn>
      {...PASSKEY}
      onSigned={(session, key) => open(key, session)}
      onError={onError}
    />
  );
}

function PasswordStep({ expired }: { expired: boolean }) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { problems, show, check, run } = useProblems<"email" | "password">();
  const open = useEntry();
  return (
    <Gate title={t("signIn.title")} subtitle={t("signIn.subtitle")}>
      <Form>
        <TextField
          label={t("field.email")}
          type="email"
          name="email"
          autoComplete="username"
          autoFocus
          maxLength={MAX.email}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={problems.email}
        />
        <PasswordField
          label={t("field.password")}
          name="password"
          autoComplete="current-password"
          maxLength={MAX.password}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={problems.password}
        />
        <FormProblem>{problems.form ?? (expired ? t("signIn.expired") : undefined)}</FormProblem>
        <MainActionKey
          {...MAIN}
          className="mt-1 w-full"
          onAction={async (key) => {
            check({
              email: !email.trim() && "form.email.missing",
              password: !password && "form.password.missing",
            });
            const session = await run(() =>
              api.post<SessionState>("/auth/login", { email, password }),
            );
            if (session.state === "signed_in") await open(key, session);
            else step(session);
          }}
        >
          {t("action.continue")}
        </MainActionKey>
      </Form>
      {passkeysSupported() && (
        <>
          <Divider>{t("signIn.or")}</Divider>
          <PasskeySignIn onError={(error) => show({ form: errorText(t, error) })} />
        </>
      )}
    </Gate>
  );
}

function SecondStep({
  methods,
  onExpired,
}: {
  methods: readonly SecondFactor[];
  onExpired: () => void;
}) {
  const t = useT();
  const totp = methods.includes("totp");
  const passkey = methods.includes("passkey");
  const [recovery, setRecovery] = useState(!totp && !passkey);
  const [code, setCode] = useState("");
  const { problems, show, check, clear, run } = useProblems<"code">({
    invalid_code: "code",
    invalid: "code",
  });
  const typed = recovery || totp;
  // The other typed method, when there is one to switch to.
  const swap = recovery ? totp : methods.includes("recovery");
  // The first step is only valid for ten minutes.
  const isExpired = (error: unknown) => error instanceof ApiError && error.code === "unauthorized";
  const passkeyFailed = (error: unknown) =>
    isExpired(error) ? onExpired() : show({ form: errorText(t, error) });
  const open = useEntry();
  return (
    <Gate title={t("signIn.second.title")} subtitle={t("signIn.second.subtitle")}>
      <Form>
        {typed && (
          <CodeField
            key={String(recovery)}
            name="code"
            autoFocus
            {...(recovery
              ? {
                  label: t("field.recoveryCode"),
                  hint: t("signIn.recovery.hint"),
                  autoComplete: "off",
                  inputMode: "text",
                  maxLength: 40,
                }
              : {})}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={problems.code}
          />
        )}
        <FormProblem>{problems.form}</FormProblem>
        {/* Two keys, not one that changes: each keeps its own progress. */}
        {typed ? (
          <MainActionKey
            key="code"
            {...MAIN}
            className="mt-1 w-full"
            onAction={async (key) => {
              check({ code: !code.trim() && "form.code.missing" });
              const session = await run(() =>
                api.post<SignedIn & { recoveryCodesLeft?: number }>(
                  `/auth/login/${recovery ? "recovery" : "totp"}`,
                  { code },
                ),
              ).catch((error) => {
                if (isExpired(error)) onExpired();
                throw error;
              });
              await open(key, session);
              if (session.recoveryCodesLeft !== undefined)
                notify({
                  tone: "done",
                  text: t.plural("recovery.left", session.recoveryCodesLeft),
                  link: { to: PATHS.settings, label: t("nav.settings") },
                });
            }}
          >
            {t("signIn.title")}
          </MainActionKey>
        ) : (
          <MainActionKey
            key="passkey"
            className="w-full"
            onAction={async (key) => {
              try {
                await open(key, await passkeyAnswer<SignedIn>(PASSKEY.options, PASSKEY.path));
              } catch (error) {
                passkeyFailed(error);
                throw error;
              }
            }}
          >
            {t("signIn.passkey")}
          </MainActionKey>
        )}
      </Form>
      {((typed && passkey) || swap) && (
        <>
          <Divider>{t("signIn.or")}</Divider>
          <div className="grid gap-2">
            {typed && passkey && <PasskeySignIn onError={passkeyFailed} />}
            {swap && (
              <Key
                size="lg"
                className="w-full"
                onClick={() => {
                  setRecovery(!recovery);
                  setCode("");
                  clear();
                }}
              >
                {recovery ? <Smartphone aria-hidden /> : <LifeBuoy aria-hidden />}
                {t(recovery ? "signIn.useCode" : "signIn.useRecovery")}
              </Key>
            )}
          </div>
        </>
      )}
      <div className="mt-5 -mb-3.5 border-t border-line pt-3">
        <button
          type="button"
          className="hit inline-flex min-h-7 items-center gap-1.5 rounded-chip text-sm text-ink-3 hover:text-ink"
          onClick={() =>
            void api
              .post("/auth/logout")
              .catch(() => {})
              .then(() => step({ state: "signed_out" }))
          }
        >
          <ArrowLeft aria-hidden />
          {t("signIn.restart")}
        </button>
      </div>
    </Gate>
  );
}

export default function SignIn() {
  const t = useT();
  const [params] = useSearchParams();
  const session = useSession();
  const [expired, setExpired] = useState(false);
  const state = session.data?.state;
  useTitle(t("signIn.title"));
  useEffect(() => {
    if (state && state !== "signed_in") forgetData();
  }, [state]);

  if (session.isPending) return null;
  if (!session.data) return <SessionProblem session={session} />;
  if (session.data.state === "signed_in")
    return <Navigate to={safeNext(params.get("next"))} replace />;
  return (
    <>
      <GateDots />
      {session.data.state === "second_factor" ? (
        <SecondStep
          methods={session.data.methods}
          onExpired={() => {
            setExpired(true);
            step({ state: "signed_out" });
          }}
        />
      ) : (
        <PasswordStep expired={expired} />
      )}
      <Notices />
    </>
  );
}
