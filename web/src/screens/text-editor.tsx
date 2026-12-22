import { type ReactNode, useState } from "react";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { Canceled } from "@/lib/errors.ts";
import { ActionKey, Key, TextArea } from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";

export type TextEditorProps = {
  /** Name the draft is kept under. */
  draft: string;
  label: string;
  value: string;
  /** Sends the text. `overwrite` is set once the person was told that the text changed. */
  onSave: (text: string, overwrite: boolean) => Promise<unknown>;
  onClose: () => void;
  /** More fields, above the text. */
  children?: ReactNode;
  /** The text cannot be empty. */
  required?: boolean;
  maxLength?: number;
  rows?: number;
};

/** Thrown by `onSave` when somebody else changed the text since it was opened. */
export class Changed extends Error {}

/**
 * Saves texts of a ticket or of a project. It is read again before a long text is replaced: an
 * agent may have rewritten it. Resolves to what the server now has.
 */
export async function saveTexts<Detail extends object>(
  path: string,
  opened: Detail,
  patch: Partial<Detail>,
  overwrite: boolean,
): Promise<Detail> {
  if (!overwrite) {
    const now = await api.get<Detail>(path);
    for (const field of Object.keys(patch) as (keyof Detail)[])
      if (now[field] !== opened[field] && now[field] !== patch[field]) throw new Changed();
  }
  return api.patch<Detail>(path, patch);
}

/** A long text being changed in place: Ctrl+Enter saves, the draft survives a change of page. */
export function TextEditor({
  draft,
  label,
  value,
  onSave,
  onClose,
  children,
  required,
  maxLength = MAX.markdown,
  rows = 12,
}: TextEditorProps) {
  const t = useT();
  const [text, setText, clear] = useDraft(draft, value);
  const [warned, setWarned] = useState(false);
  const { problems, check, show, run } = useProblems<"text">();
  return (
    <Form>
      {children}
      <TextArea
        label={label}
        hint={t("form.markdown.hint")}
        rows={rows}
        maxLength={maxLength}
        value={text}
        autoFocus={!children}
        onChange={(event) => setText(event.target.value)}
        error={problems.text}
      />
      <FormProblem>{problems.form}</FormProblem>
      <div className="flex flex-wrap justify-end gap-2">
        <Key
          onClick={() => {
            clear();
            onClose();
          }}
        >
          {t("action.cancel")}
        </Key>
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ text: required && !text.trim() && "form.text.missing" });
            await run(async () => {
              try {
                await onSave(text, warned);
              } catch (error) {
                if (!(error instanceof Changed)) throw error;
                setWarned(true);
                show({ form: t("form.changed") });
                throw new Canceled();
              }
            });
            clear();
            onClose();
          }}
        >
          {t(warned ? "action.overwrite" : "action.save")}
        </ActionKey>
      </div>
    </Form>
  );
}
