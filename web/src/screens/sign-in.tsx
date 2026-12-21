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
import { PATHS } from "@/shell/nav.ts";
import { Divider, Gate, MainActionKey, TextField } from "@/ui/index.ts";
import { CodeField } from "./code-field.tsx";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { Notices } from "./notices.tsx";
import { SessionProblem, useTitle } from "./parts.tsx";
import { PasskeyKey } from "./passkey-key.tsx";
import { PasswordField } from "./password-field.tsx";

const proceed = (session: SessionState) =>
  session.state === "signed_in"
    ? enter(session)
    : queryClient.setQueryData(sessionQuery.queryKey, session);

/** Signs in with a passkey alone, or as the second step after the password. */
const PasskeySignIn = ({ onError }: { onError: (error: unknown) => void }) => (
  <PasskeyKey<SignedIn>
    options="/auth/passkey/options"
    path="/auth/passkey/login"
    onSigned={enter}
    onError={onError}
  />
);

function PasswordStep({ expired }: { expired: boolean }) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { problems, show, check, run } = useProblems<"email" | "password">();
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
          onAction={async () => {
            check({
              email: !email.trim() && "form.email.missing",
              password: !password && "form.password.missing",
            });
            proceed(await run(() => api.post<SessionState>("/auth/login", { email, password })));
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
  const [recovery, setRecovery] = useState(!totp && !methods.includes("passkey"));
  const [code, setCode] = useState("");
  const { problems, show, check, clear, run } = useProblems<"code">({
    invalid_code: "code",
    invalid: "code",
  });
  const typed = recovery || totp;
  // The first step is only valid for ten minutes.
  const isExpired = (error: unknown) => error instanceof ApiError && error.code === "unauthorized";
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
        {typed && (
          <MainActionKey
            {...MAIN}
            className="mt-1 w-full"
            onAction={async () => {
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
              enter(session);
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
        )}
      </Form>
      {methods.includes("passkey") && (
        <>
          {typed && <Divider>{t("signIn.or")}</Divider>}
          <PasskeySignIn
            onError={(error) =>
              isExpired(error) ? onExpired() : show({ form: errorText(t, error) })
            }
          />
        </>
      )}
      <div className="mt-4 grid justify-items-start gap-1">
        {methods.includes("recovery") && (
          <TextKey
            onClick={() => {
              setRecovery(!recovery || !totp);
              setCode("");
              clear();
            }}
          >
            {t(recovery && totp ? "signIn.useCode" : "signIn.useRecovery")}
          </TextKey>
        )}
        <TextKey
          onClick={() =>
            void api
              .post("/auth/logout")
              .catch(() => {})
              .then(() => proceed({ state: "signed_out" }))
          }
        >
          {t("signIn.restart")}
        </TextKey>
      </div>
    </Gate>
  );
}

/** A quiet action written like a link. */
function TextKey({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="hit min-h-7 rounded-chip text-sm text-ink-2 underline decoration-ink-3 underline-offset-2 coarse:min-h-11"
    >
      {children}
    </button>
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
      {session.data.state === "second_factor" ? (
        <SecondStep
          methods={session.data.methods}
          onExpired={() => {
            setExpired(true);
            proceed({ state: "signed_out" });
          }}
        />
      ) : (
        <PasswordStep expired={expired} />
      )}
      <Notices />
    </>
  );
}
