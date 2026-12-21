import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { errorText } from "@/lib/errors.ts";
import { useIdentityRequest } from "@/lib/reauth.ts";
import { passkeysSupported } from "@/lib/webauthn.ts";
import { ActionKey, Dialog, Divider } from "@/ui/index.ts";
import { CodeField } from "./code-field.tsx";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { PasskeyKey } from "./passkey-key.tsx";
import { PasswordField } from "./password-field.tsx";
import { accountQuery } from "./settings/queries.ts";

/** Asks who is there before a sensitive action; the action then runs by itself. */
export function ConfirmIdentity() {
  const t = useT();
  const request = useIdentityRequest();
  if (!request) return null;
  return (
    <Dialog
      open
      onOpenChange={request.cancel}
      title={t("identity.title")}
      description={t("identity.text")}
    >
      <Means onDone={request.done} />
    </Dialog>
  );
}

function Means({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { data: account } = useQuery(accountQuery);
  // Until the account is known, offer both: the server says which one it does not have.
  const passkey = passkeysSupported() && (account?.passkeys.length ?? 1) > 0;
  const code = account ? account.totp !== null : true;
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const { problems, show, check, run } = useProblems<"password" | "code">({
    invalid_credentials: "password",
    invalid_code: "code",
  });
  return (
    <>
      {passkey && (
        <PasskeyKey
          variant={code ? "plain" : "primary"}
          data-initial-focus
          options="/auth/confirm/passkey/options"
          path="/auth/confirm/passkey"
          onSigned={onDone}
          onError={(error) => show({ form: errorText(t, error) })}
        />
      )}
      {passkey && code && <Divider>{t("signIn.or")}</Divider>}
      {code ? (
        <Form>
          <PasswordField
            label={t("field.password")}
            name="password"
            autoComplete="current-password"
            maxLength={MAX.password}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={problems.password}
          />
          <CodeField
            name="code"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            error={problems.code}
          />
          <FormProblem>{problems.form}</FormProblem>
          <ActionKey
            {...MAIN}
            size="lg"
            className="mt-1 w-full"
            onAction={async () => {
              check({
                password: !password && "form.password.missing",
                code: !typed.trim() && "form.code.missing",
              });
              await run(() => api.post("/auth/confirm/password", { password, code: typed }));
              onDone();
            }}
          >
            {t("identity.confirm")}
          </ActionKey>
        </Form>
      ) : (
        <FormProblem>{problems.form}</FormProblem>
      )}
      {!passkey && !code && <p className="text-ink-2">{t("identity.none")}</p>}
    </>
  );
}
