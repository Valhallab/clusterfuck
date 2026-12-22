import { useState } from "react";
import type { Label } from "#shared/labels.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { notify } from "@/lib/notices.ts";
import { labelsQuery, queryClient, refreshLists } from "@/lib/query.ts";
import { ActionKey, Dialog, Swatches, TextField } from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";

const COLORS = [
  ["gray", "#95A2B3"],
  ["red", "#EB5757"],
  ["orange", "#F2994A"],
  ["yellow", "#F2C94C"],
  ["green", "#4CB782"],
  ["blue", "#4EA7FC"],
  ["violet", "#BB87FC"],
] as const;

export const labelPath = (name: string) => apiPath(`/labels/${encodeURIComponent(name)}`);

/** Reads again the labels, and the tickets that show their names. */
export async function refreshLabels(): Promise<void> {
  refreshLists();
  void queryClient.invalidateQueries({ queryKey: ["ticket"] });
  await queryClient.invalidateQueries({ queryKey: labelsQuery.queryKey });
}

/** A new label, or `label` to change. `onSaved` is given the name it ends up with. */
export function LabelWindow({
  label,
  onSaved,
  onClose,
}: {
  label?: Label;
  onSaved?: (name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(label?.name ?? "");
  const [description, setDescription] = useState(label?.description ?? "");
  const [color, setColor] = useState<string>(label?.color ?? COLORS[0][1]);
  const { problems, check, run } = useProblems<"name">({ conflict: "name" });
  const colors = COLORS.map(([id, value]) => ({
    color: value as string,
    label: t(`labels.color.${id}`),
  }));
  // A colour that came from elsewhere stays among the choices.
  if (label && !colors.some((choice) => choice.color === label.color))
    colors.push({ color: label.color, label: t("labels.color.own") });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t(label ? "labels.edit" : "action.newLabel")}
      description={label ? undefined : t("labels.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ name: !name.trim() && "form.name.missing" });
            const body = { name, description, color };
            const saved = await run(() =>
              label
                ? api.patch<Label>(labelPath(label.name), body)
                : api.post<Label>(apiPath("/labels"), body),
            );
            await refreshLabels();
            if (!label) notify({ tone: "done", text: t("labels.created", { name: saved.name }) });
            onClose();
            onSaved?.(saved.name);
          }}
        >
          {t(label ? "action.save" : "labels.create")}
        </ActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.name")}
          autoComplete="off"
          maxLength={MAX.labelName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={problems.name}
        />
        <TextField
          label={t("field.description")}
          hint={t("labels.description.hint")}
          autoComplete="off"
          maxLength={MAX.labelDescription}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <p aria-hidden className="mb-2.5 font-medium">
          {t("labels.color")}
        </p>
        <Swatches
          aria-label={t("labels.color")}
          value={color}
          onValueChange={setColor}
          options={colors}
          className="flex-wrap p-1"
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}
