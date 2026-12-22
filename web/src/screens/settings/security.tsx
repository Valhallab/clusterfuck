import { KeyRound, LifeBuoy, LockKeyhole, Pencil, Plus, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { AccountInfo, PasskeyInfo } from "#shared/auth.ts";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { MAX, PASSWORD_MIN } from "@/lib/constants.ts";
import { deviceName } from "@/lib/device.ts";
import { notify } from "@/lib/notices.ts";
import { shortDay, useNow } from "@/lib/time.ts";
import { createPasskey, passkeysSupported } from "@/lib/webauthn.ts";
import {
  ActionKey,
  Dialog,
  Field,
  Key,
  Panel,
  PanelHeader,
  Switch,
  TextField,
} from "@/ui/index.ts";
import { CodeField } from "../code-field.tsx";
import { useRemoval } from "../confirm-removal.tsx";
import { Form, FormProblem, MAIN, useProblems } from "../form.tsx";
import { PasswordField, passwordProblem } from "../password-field.tsx";
import { RecoveryCodes } from "../secret-text.tsx";
import { type TotpSecret, TotpSetup } from "../totp-setup.tsx";
import { accountQuery, refreshAccess, sessionsQuery } from "./queries.ts";

const refreshAccount = () => refreshAccess(accountQuery);

type WindowProps = { onClose: () => void };

function PasskeyWindow({ passkey, onClose }: WindowProps & { passkey?: PasskeyInfo }) {
  const t = useT();
  const [name, setName] = useState(() => passkey?.name ?? deviceName() ?? t("passkey.defaultName"));
  const { problems, check, run } = useProblems<"name">();
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t(passkey ? "passkey.rename" : "passkey.add")}
      description={passkey ? undefined : t("passkey.add.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ name: !name.trim() && "form.name.missing" });
            await run(() =>
              passkey
                ? api.patch(`/auth/passkeys/${passkey.id}`, { name })
                : (async () => {
                    const { options } = await api.post<{
                      options: PublicKeyCredentialCreationOptionsJSON;
                    }>("/auth/passkeys/options");
                    await api.post("/auth/passkeys", {
                      name,
                      response: await createPasskey(options),
                    });
                  })(),
            );
            await refreshAccount();
            onClose();
          }}
        >
          {t(passkey ? "action.save" : "action.continue")}
        </ActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.name")}
          hint={t("passkey.name.hint")}
          autoComplete="off"
          maxLength={MAX.factorName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={problems.name}
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}

function TotpWindow({ totp, onClose }: WindowProps & { totp: TotpSecret }) {
  const t = useT();
  const [code, setCode] = useState("");
  const { problems, check, run } = useProblems<"code">({ invalid_code: "code" });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t("totp.title")}
      description={t("totp.subtitle")}
      fullOnPhone
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ code: !code.trim() && "form.code.missing" });
            await run(() => api.post("/auth/totp", { code }));
            await refreshAccount();
            onClose();
          }}
        >
          {t("totp.enable")}
        </ActionKey>
      }
    >
      <TotpSetup totp={totp} />
      <Form>
        <CodeField
          value={code}
          onChange={(event) => setCode(event.target.value)}
          error={problems.code}
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}

function PasswordWindow({ onClose }: WindowProps) {
  const t = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const { problems, check, run } = useProblems<"current" | "new">({
    invalid_credentials: "current",
    invalid: "new",
  });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t("password.change")}
      description={t("password.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ current: !current && "form.password.missing", new: passwordProblem(next) });
            await run(() => api.post("/auth/password", { current, new: next }));
            void refreshAccess(sessionsQuery);
            notify({ tone: "done", text: t("password.changed") });
            onClose();
          }}
        >
          {t("password.change")}
        </ActionKey>
      }
    >
      <Form>
        <PasswordField
          label={t("field.currentPassword")}
          autoComplete="current-password"
          maxLength={MAX.password}
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          error={problems.current}
        />
        <PasswordField
          label={t("field.newPassword")}
          hint={t("form.password.hint", { count: PASSWORD_MIN })}
          autoComplete="new-password"
          maxLength={MAX.password}
          value={next}
          onChange={(event) => setNext(event.target.value)}
          error={problems.new}
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}

function RecoveryWindow({ onClose }: WindowProps) {
  const t = useT();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [making, setMaking] = useState(false);
  const { problems, run } = useProblems();
  return codes ? (
    <Dialog
      open
      // Shown once: only the key that says they are kept closes the window.
      onOpenChange={() => {}}
      title={t("recovery.title")}
      description={t("recovery.subtitle")}
      footer={
        <Key variant="primary" size="lg" onClick={onClose}>
          {t("recovery.saved")}
        </Key>
      }
    >
      <RecoveryCodes codes={codes} />
    </Dialog>
  ) : (
    <Dialog
      open
      // Not while the codes are being made: they are shown here, once.
      onOpenChange={() => !making && onClose()}
      title={t("recovery.renew.title")}
      description={t("recovery.renew.text")}
      footer={
        <>
          <Key onClick={onClose} disabled={making} data-initial-focus>
            {t("action.cancel")}
          </Key>
          <ActionKey
            onAction={async () => {
              setMaking(true);
              try {
                const made = await run(() => api.post<{ codes: string[] }>("/auth/recovery-codes"));
                setCodes(made.codes);
                void refreshAccount();
              } finally {
                setMaking(false);
              }
            }}
          >
            {t("recovery.renew")}
          </ActionKey>
        </>
      }
    >
      <FormProblem>{problems.form}</FormProblem>
    </Dialog>
  );
}

type Open =
  | { window: "passkey"; passkey?: PasskeyInfo }
  | { window: "password" | "recovery" }
  | { window: "totp"; totp: TotpSecret };

/** The ways to sign in: passkeys, 6-digit code, recovery codes, password. */
export function Security({ account }: { account: AccountInfo }) {
  const t = useT();
  const now = useNow();
  const [open, setOpen] = useState<Open | null>(null);
  const [starting, setStarting] = useState(false);
  const { problems, run } = useProblems();
  const removal = useRemoval();
  const close = () => setOpen(null);
  const day = (at: string) => shortDay(t.language, at, now);

  const setTotp = async (on: boolean) => {
    if (!on) {
      removal.ask({
        title: t("totp.remove.title"),
        text: t("totp.remove.text"),
        action: t("action.remove"),
        run: async () => {
          await api.delete("/auth/totp");
          await refreshAccount();
        },
      });
      return;
    }
    setStarting(true);
    try {
      const totp = await run(() => api.post<TotpSecret>("/auth/totp/setup"));
      setOpen({ window: "totp", totp });
    } catch {
      // Shown in the panel.
    } finally {
      setStarting(false);
    }
  };

  return (
    <Panel>
      <PanelHeader title={t("settings.security")}>
        {passkeysSupported() && (
          <Key size="sm" onClick={() => setOpen({ window: "passkey" })}>
            <Plus aria-hidden />
            {t("passkey.add")}
          </Key>
        )}
      </PanelHeader>
      {account.passkeys.map((passkey) => (
        <Field
          key={passkey.id}
          icon={<KeyRound aria-hidden />}
          label={t("passkey.named", { name: passkey.name })}
          hint={
            passkey.lastUsedAt
              ? t("passkey.used", { added: day(passkey.createdAt), used: day(passkey.lastUsedAt) })
              : t("passkey.added", { added: day(passkey.createdAt) })
          }
        >
          <span className="flex gap-2 coarse:gap-4">
            <Key
              size="sm"
              iconOnly
              aria-label={t("passkey.rename.named", { name: passkey.name })}
              onClick={() => setOpen({ window: "passkey", passkey })}
            >
              <Pencil aria-hidden />
            </Key>
            <Key
              size="sm"
              onClick={() =>
                removal.ask({
                  title: t("passkey.remove.title", { name: passkey.name }),
                  text: t("passkey.remove.text"),
                  action: t("action.remove"),
                  run: async () => {
                    await api.delete(`/auth/passkeys/${passkey.id}`);
                    await refreshAccount();
                  },
                })
              }
            >
              {t("action.remove")}
            </Key>
          </span>
        </Field>
      ))}
      <Field
        icon={<ShieldCheck aria-hidden />}
        label={t("totp.name")}
        hint={
          account.totp ? t("totp.since", { date: day(account.totp.enabledAt) }) : t("totp.hint")
        }
        labelId="setting-totp"
      >
        <Switch
          aria-labelledby="setting-totp"
          checked={account.totp !== null}
          disabled={starting}
          onCheckedChange={(on) => void setTotp(on)}
        />
      </Field>
      <Field
        icon={<LifeBuoy aria-hidden />}
        label={t("recovery.name")}
        hint={t("recovery.count", {
          left: account.recoveryCodes.left,
          total: account.recoveryCodes.total,
        })}
      >
        <Key size="sm" onClick={() => setOpen({ window: "recovery" })}>
          {t("recovery.renew")}
        </Key>
      </Field>
      <Field icon={<LockKeyhole aria-hidden />} label={t("field.password")} hint={account.email}>
        <Key size="sm" onClick={() => setOpen({ window: "password" })}>
          {t("password.edit")}
        </Key>
      </Field>
      <FormProblem>{problems.form}</FormProblem>
      {open?.window === "passkey" && <PasskeyWindow passkey={open.passkey} onClose={close} />}
      {open?.window === "totp" && <TotpWindow totp={open.totp} onClose={close} />}
      {open?.window === "password" && <PasswordWindow onClose={close} />}
      {open?.window === "recovery" && <RecoveryWindow onClose={close} />}
      {removal.window}
    </Panel>
  );
}
