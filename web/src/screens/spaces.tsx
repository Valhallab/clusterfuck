/** The creation of a space: on a new installation, then in a window for the next ones. */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Space } from "#shared/spaces.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { MAX, SPACE_KEY } from "@/lib/constants.ts";
import { ticketsPath } from "@/lib/filters.ts";
import { notify } from "@/lib/notices.ts";
import { ActionKey, Dialog, MainActionKey, PageHead, Panel, TextField } from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { useTitle } from "./parts.tsx";

/** "Nova Lab" gives "NL", "Nova" gives "NOVA": a proposal, that can be changed. */
function proposedKey(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[^A-Za-z0-9\s]/g, "")
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  const key = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "");
  return key.replace(/^\d+/, "").slice(0, 4);
}

function useNewSpace() {
  const t = useT();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const key = typed ?? proposedKey(name);
  const { problems, check, run } = useProblems<"name" | "key">({ conflict: "key" });
  return {
    fields: (
      <>
        <TextField
          label={t("field.name")}
          name="space"
          autoComplete="off"
          maxLength={MAX.spaceName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={problems.name}
        />
        <TextField
          label={t("space.key")}
          hint={t("space.key.hint", { example: `${key || "NV"}-12` })}
          mono
          autoComplete="off"
          maxLength={10}
          value={key}
          onChange={(event) => setTyped(event.target.value.toUpperCase())}
          error={problems.key}
        />
        <FormProblem>{problems.form}</FormProblem>
      </>
    ),
    async create(): Promise<Space> {
      check({
        name: !name.trim() && "form.name.missing",
        key: !SPACE_KEY.test(key) && "space.key.wrong",
      });
      const space = await run(() => api.post<Space>(apiPath("/spaces"), { key, name }));
      await client.invalidateQueries({ queryKey: ["spaces"] });
      return space;
    },
  };
}

/** A new installation: tickets live in spaces, and there is none yet. */
export function FirstSpace() {
  const t = useT();
  const { fields, create } = useNewSpace();
  useTitle(t("nav.tickets"));
  return (
    <>
      <PageHead title={t("nav.tickets")} />
      <Panel className="max-w-120">
        <h2 className="text-lg font-semibold">{t("space.first.title")}</h2>
        <p className="mt-1 mb-4 text-ink-3">{t("space.first.text")}</p>
        <Form>
          {fields}
          <MainActionKey
            {...MAIN}
            onAction={async () => {
              await create();
            }}
          >
            {t("space.create")}
          </MainActionKey>
        </Form>
      </Panel>
    </>
  );
}

/**
 * A new space. `first`: asked for before the ticket or the project the person wanted, which has
 * nowhere to go yet; its own window takes over once the space is there.
 */
export function NewSpace({ first, onClose }: { first?: boolean; onClose: () => void }) {
  const t = useT();
  const { fields, create } = useNewSpace();
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t(first ? "space.first.title" : "action.newSpace")}
      description={t("space.first.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            const space = await create();
            if (first) return;
            notify({
              tone: "done",
              text: t("space.created", { name: space.name }),
              link: { to: ticketsPath({ space: [space.key] }), label: t("action.open") },
            });
            onClose();
          }}
        >
          {t("space.create")}
        </ActionKey>
      }
    >
      <Form>{fields}</Form>
    </Dialog>
  );
}
