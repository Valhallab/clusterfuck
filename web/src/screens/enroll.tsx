import { KeyRound, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { SignedIn } from "#shared/auth.ts";
import { useT } from "@/i18n/index.ts";
import { ApiError, api } from "@/lib/api.ts";
import { MAX, PASSWORD_MIN } from "@/lib/constants.ts";
import { deviceName } from "@/lib/device.ts";
import { errorText } from "@/lib/errors.ts";
import { enter } from "@/lib/session.ts";
import { fullMoment } from "@/lib/time.ts";
import { createPasskey, passkeysSupported } from "@/lib/webauthn.ts";
import { readAhead } from "@/routes.tsx";
import { Divider, Gate, GateDots, Key, MainActionKey, TextField, usePageTurn } from "@/ui/index.ts";
import { CodeField } from "./code-field.tsx";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { useTitle } from "./parts.tsx";
import { PasswordField, passwordProblem } from "./password-field.tsx";
import { RecoveryCodes } from "./secret-text.tsx";
import { type TotpSecret, TotpSetup } from "./totp-setup.tsx";

type LinkInfo = {
  kind: "new" | "reset";
  email: string | null;
  name: string | null;
  expiresAt: string;
};
type Started = { passkey: PublicKeyCredentialCreationOptionsJSON; totp: TotpSecret };
type Finished = SignedIn & { recoveryCodes: string[] };

function Identity({
  token,
  link,
  onStarted,
}: {
  token: string;
  link: LinkInfo;
  onStarted: (started: Started, password: string) => void;
}) {
  const t = useT();
  const fresh = link.kind === "new";
  const [email, setEmail] = useState(link.email ?? "");
  const [name, setName] = useState(link.name ?? "");
  const [password, setPassword] = useState("");
  const { problems, check, run } = useProblems<"email" | "name" | "password">();
  return (
    <Gate
      title={t(fresh ? "enroll.title" : "enroll.reset.title")}
      subtitle={
        fresh
          ? t("enroll.subtitle", { time: fullMoment(t.language, link.expiresAt) })
          : t("enroll.reset.subtitle", { name: link.name ?? "" })
      }
    >
      <Form>
        <TextField
          label={t("field.email")}
          type="email"
          name="email"
          autoComplete="username"
          autoFocus={fresh}
          readOnly={!fresh}
          maxLength={MAX.email}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={problems.email}
        />
        {fresh && (
          <TextField
            label={t("field.yourName")}
            hint={t("enroll.name.hint")}
            name="name"
            autoComplete="name"
            maxLength={MAX.actorName}
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={problems.name}
          />
        )}
        <PasswordField
          label={t(fresh ? "field.password" : "field.newPassword")}
          hint={t("form.password.hint", { count: PASSWORD_MIN })}
          name="password"
          autoComplete="new-password"
          autoFocus={!fresh}
          maxLength={MAX.password}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={problems.password}
        />
        <FormProblem>{problems.form}</FormProblem>
        <MainActionKey
          {...MAIN}
          className="mt-1 w-full"
          onAction={async () => {
            check({
              email: !/^\S+@\S+\.\S+$/.test(email.trim()) && "form.email.wrong",
              name: fresh && !name.trim() && "form.name.missing",
              password: passwordProblem(password),
            });
            const started = await run(() =>
              api.post<Started>("/auth/enroll/start", {
                token,
                ...(fresh ? { email, name } : {}),
              }),
            );
            onStarted(started, password);
          }}
        >
          {t("action.continue")}
        </MainActionKey>
      </Form>
    </Gate>
  );
}

function Factor({
  token,
  password,
  started,
  onDone,
  onRestart,
}: {
  token: string;
  password: string;
  started: Started;
  onDone: (finished: Finished) => void;
  onRestart: () => void;
}) {
  const t = useT();
  const [app, setApp] = useState(!passkeysSupported());
  const [code, setCode] = useState("");
  const { problems, check, clear, run } = useProblems<"code">({ invalid_code: "code" });
  const finish = async (factor: () => Promise<unknown>) => {
    const finished = await run(async () =>
      api.post<Finished>("/auth/enroll/finish", { token, password, factor: await factor() }),
    ).catch((error) => {
      // Too long since the previous step: its challenge is over, ask for another.
      if (error instanceof ApiError && error.code === "flow_expired") onRestart();
      throw error;
    });
    onDone(finished);
  };
  return app ? (
    <Gate title={t("totp.title")} subtitle={t("totp.subtitle")}>
      <TotpSetup totp={started.totp} />
      <Form>
        <CodeField
          name="code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          error={problems.code}
        />
        <FormProblem>{problems.form}</FormProblem>
        <MainActionKey
          {...MAIN}
          className="mt-1 w-full"
          onAction={async () => {
            check({ code: !code.trim() && "form.code.missing" });
            await finish(async () => ({ type: "totp", code }));
          }}
        >
          {t("action.continue")}
        </MainActionKey>
      </Form>
      {passkeysSupported() && (
        <>
          <Divider>{t("signIn.or")}</Divider>
          <Key
            size="lg"
            className="w-full"
            onClick={() => {
              clear();
              setApp(false);
            }}
          >
            <KeyRound aria-hidden />
            {t("enroll.factor.usePasskey")}
          </Key>
        </>
      )}
    </Gate>
  ) : (
    <Gate title={t("enroll.factor.title")} subtitle={t("enroll.factor.subtitle")}>
      <FormProblem>{problems.form}</FormProblem>
      <MainActionKey
        className="w-full"
        onAction={() =>
          finish(async () => ({
            type: "passkey",
            name: deviceName() ?? t("passkey.defaultName"),
            response: await createPasskey(started.passkey),
          }))
        }
      >
        {t("enroll.factor.passkey")}
      </MainActionKey>
      <Divider>{t("signIn.or")}</Divider>
      <Key
        size="lg"
        className="w-full"
        onClick={() => {
          clear();
          setApp(true);
        }}
      >
        <Smartphone aria-hidden />
        {t("enroll.factor.app")}
      </Key>
    </Gate>
  );
}

/** `/enroll#<token>`: the first access to the application, or a new one after a loss. */
export default function Enroll() {
  const token = useLocation().hash.slice(1);
  return (
    <>
      <GateDots />
      <Enrollment key={token} token={token} />
    </>
  );
}

function Enrollment({ token }: { token: string }) {
  const t = useT();
  const navigate = useNavigate();
  const [link, setLink] = useState<LinkInfo | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [step, setStep] = useState<{ started: Started; password: string } | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [tries, setTries] = useState(0);
  const turnPage = usePageTurn();
  useTitle(t("enroll.title"));

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks for another read
  useEffect(() => {
    let current = true;
    setProblem(null);
    api
      .post<LinkInfo>("/auth/enroll/check", { token })
      .then((info) => current && setLink(info))
      .catch((error) => current && setProblem(error));
    return () => {
      current = false;
    };
  }, [token, tries]);

  if (finished)
    return (
      <Gate title={t("recovery.title")} subtitle={t("recovery.subtitle")}>
        <RecoveryCodes codes={finished.recoveryCodes} />
        <MainActionKey
          className="mt-5 w-full"
          onAction={(key) =>
            turnPage(
              key,
              () => {
                enter(finished);
                void navigate("/", { replace: true });
              },
              () => readAhead("/"),
            )
          }
        >
          {t("recovery.saved")}
        </MainActionKey>
      </Gate>
    );
  if (problem) {
    const refused =
      problem instanceof ApiError && ["invalid", "invalid_link"].includes(problem.code);
    return (
      <Gate title={t(refused ? "enroll.closed.title" : "screen.problem")}>
        <p role="alert" className="mt-2 mb-4.5 text-ink-2">
          {refused ? t("enroll.closed.text") : errorText(t, problem)}
        </p>
        {refused ? (
          <Key asChild size="lg" className="w-full">
            <Link to="/sign-in">{t("enroll.closed.signIn")}</Link>
          </Key>
        ) : (
          <Key size="lg" className="w-full" onClick={() => setTries(tries + 1)}>
            {t("action.retry")}
          </Key>
        )}
      </Gate>
    );
  }
  if (!link) return null;
  if (step)
    return (
      <Factor
        token={token}
        password={step.password}
        started={step.started}
        onDone={setFinished}
        onRestart={() => setStep(null)}
      />
    );
  return (
    <Identity
      token={token}
      link={link}
      onStarted={(started, password) => setStep({ started, password })}
    />
  );
}
