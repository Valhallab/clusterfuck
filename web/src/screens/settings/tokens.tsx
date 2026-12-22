import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import type { TokenInfo } from "#shared/auth.ts";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { spacesQuery } from "@/lib/query.ts";
import {
  ActionKey,
  Dialog,
  Empty,
  Field,
  Key,
  Panel,
  PanelHeader,
  Rows,
  Segmented,
  Switch,
  TextField,
  TokenRow,
} from "@/ui/index.ts";
import { useRemoval } from "../confirm-removal.tsx";
import { Form, FormProblem, MAIN, useProblems } from "../form.tsx";
import { When } from "../parts.tsx";
import { CopyKey } from "../secret-text.tsx";
import { refreshAccess, tokensQuery } from "./queries.ts";

const refreshTokens = () => refreshAccess(tokensQuery);

function Once({ label, text }: { label: string; text: string }) {
  return (
    <div className="mb-4 last:mb-0">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="flex-1 font-medium">{label}</span>
        <CopyKey text={text} />
      </div>
      <pre
        // Left out of the pictures the glass takes of the page: a secret is not copied anywhere.
        data-glass-skip=""
        className="well overflow-x-auto rounded-card p-3 font-mono text-mono break-all whitespace-pre-wrap text-ink select-all"
      >
        {text}
      </pre>
    </div>
  );
}

function NewToken({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const reach = useId();
  const [name, setName] = useState("");
  const [canWrite, setCanWrite] = useState(true);
  const [all, setAll] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const { problems, check, run } = useProblems<"name" | "spaces">({ name_taken: "name" });

  if (secret)
    return (
      <Dialog
        open
        size="md"
        // Shown once: only the key that says it is kept closes the window.
        onOpenChange={() => {}}
        title={t("token.created")}
        description={t("token.created.text")}
        footer={
          <Key variant="primary" size="lg" onClick={onClose}>
            {t("token.saved")}
          </Key>
        }
      >
        <Once label={t("token.secret")} text={secret} />
        <Once
          label={t("token.command")}
          text={`claude mcp add --transport http tickets ${window.location.origin}/mcp \\\n  --header "Authorization: Bearer $TICKETS_TOKEN"`}
        />
        <p className="text-xs text-ink-3">{t("token.command.hint")}</p>
      </Dialog>
    );
  return (
    <Dialog
      open
      // Not while the token is being made: its secret is shown here, once.
      onOpenChange={() => !making && onClose()}
      size="md"
      title={t("token.new")}
      description={t("token.new.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({
              name: !name.trim() && "form.name.missing",
              spaces: !all && chosen.length === 0 && "token.spaces.missing",
            });
            setMaking(true);
            const created = await run(() =>
              api.post<{ secret: string }>("/auth/tokens", {
                name,
                canWrite,
                spaces: all ? "all" : chosen,
              }),
            ).finally(() => setMaking(false));
            setSecret(created.secret);
            void refreshTokens();
          }}
        >
          {t("token.create")}
        </ActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.name")}
          hint={t("token.name.hint")}
          autoComplete="off"
          maxLength={MAX.actorName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={problems.name}
        />
        <Field label={t("token.rights")}>
          <Segmented
            aria-label={t("token.rights")}
            value={canWrite ? "write" : "read"}
            onValueChange={(rights) => setCanWrite(rights === "write")}
            options={[
              { value: "write", label: t("token.readWrite") },
              { value: "read", label: t("token.read") },
            ]}
          />
        </Field>
        <Field label={t("token.allSpaces")} hint={t("token.allSpaces.hint")} labelId={reach}>
          <Switch aria-labelledby={reach} checked={all} onCheckedChange={setAll} />
        </Field>
        {!all &&
          spaces.map((space) => (
            <Field key={space.key} label={space.name} labelId={`token-${space.key}`}>
              <Switch
                aria-labelledby={`token-${space.key}`}
                checked={chosen.includes(space.key)}
                onCheckedChange={(on) =>
                  setChosen(on ? [...chosen, space.key] : chosen.filter((key) => key !== space.key))
                }
              />
            </Field>
          ))}
        <FormProblem>{problems.spaces ?? problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}

/** The tokens agents connect with. */
export function Tokens({ tokens }: { tokens: readonly TokenInfo[] }) {
  const t = useT();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const [creating, setCreating] = useState(false);
  const removal = useRemoval();
  const active = tokens.filter((token) => token.revokedAt === null);
  return (
    <Panel id="tokens">
      <PanelHeader title={t("token.title")}>
        <Key variant="primary" size="sm" onClick={() => setCreating(true)}>
          <Plus aria-hidden />
          {t("token.new")}
        </Key>
      </PanelHeader>
      {active.length === 0 ? (
        <Empty title={t("token.none")}>{t("token.none.text")}</Empty>
      ) : (
        <Rows>
          {active.map((token) => (
            <TokenRow
              key={token.id}
              name={token.name}
              scope={t(token.canWrite ? "token.scope.write" : "token.scope.read")}
              spaces={
                token.spaces === "all"
                  ? t("token.scope.all")
                  : token.spaces
                      .map((key) => spaces.find((space) => space.key === key)?.name ?? key)
                      .join(", ")
              }
              lastUsed={token.lastUsedAt ? <When at={token.lastUsedAt} /> : t("token.never")}
              action={
                <Key
                  size="sm"
                  aria-label={t("token.revoke.named", { name: token.name })}
                  onClick={() =>
                    removal.ask({
                      title: t("token.revoke.title", { name: token.name }),
                      text: t("token.revoke.text"),
                      action: t("token.revoke"),
                      run: async () => {
                        await api.delete(`/auth/tokens/${token.id}`);
                        await refreshTokens();
                      },
                    })
                  }
                >
                  {t("token.revoke")}
                </Key>
              }
            />
          ))}
        </Rows>
      )}
      {creating && <NewToken onClose={() => setCreating(false)} />}
      {removal.window}
    </Panel>
  );
}
