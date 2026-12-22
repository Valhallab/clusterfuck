import { type ReactNode, useState } from "react";
import { type MessageKey, useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { Canceled } from "@/lib/errors.ts";
import { ActionKey, Key, TextArea, TextField } from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";

export type TextEditorProps = {
  /** Name the draft is kept under. */
  draft: string;
  label: string;
  value: string;
  /** The title or the name of what is written, above the text. It cannot be empty. */
  heading?: { label: string; value: string; maxLength: number; missing: MessageKey };
  /** Sends the texts. `overwrite` is set once the person was told that they changed. */
  onSave: (text: string, overwrite: boolean, heading: string) => Promise<unknown>;
  onClose: () => void;
  /** More fields, between the heading and the text. */
  children?: ReactNode;
  /** The text cannot be empty. */
  required?: boolean;
  maxLength?: number;
  rows?: number;
};

/** Thrown by `onSave` when somebody else changed the same text since it was opened. */
export class Changed extends Error {}

/**
 * Saves the texts of a ticket or of a project that differ from `opened`, what the person started
 * from. They are read again first: an agent may have rewritten them. Resolves to what the server
 * now has.
 */
export async function saveTexts<Detail extends object>(
  path: string,
  opened: Detail,
  texts: Partial<Detail>,
  overwrite: boolean,
): Promise<Detail> {
  const now = await api.get<Detail>(path);
  const written = (Object.keys(texts) as (keyof Detail)[]).filter(
    (field) => texts[field] !== opened[field],
  );
  if (written.length === 0) return now;
  if (
    !overwrite &&
    written.some((field) => now[field] !== opened[field] && now[field] !== texts[field])
  )
    throw new Changed();
  return api.patch<Detail>(path, Object.fromEntries(written.map((field) => [field, texts[field]])));
}

/** A long text being changed in place: Ctrl+Enter saves, the draft survives a change of page. */
export function TextEditor({
  draft,
  label,
  value,
  heading,
  onSave,
  onClose,
  children,
  required,
  maxLength = MAX.markdown,
  rows = 12,
}: TextEditorProps) {
  const t = useT();
  const [text, setText, clearText] = useDraft(draft, value);
  const [head, setHead, clearHead] = useDraft(`${draft} heading`, heading?.value ?? "");
  const [warned, setWarned] = useState(false);
  const { problems, check, show, run } = useProblems<"text" | "heading">();
  const close = () => {
    clearText();
    clearHead();
    onClose();
  };
  return (
    <Form>
      {heading && (
        <>
          <h1 className="sr-only">{heading.value}</h1>
          <TextField
            label={heading.label}
            autoFocus
            maxLength={heading.maxLength}
            value={head}
            onChange={(event) => setHead(event.target.value)}
            error={problems.heading}
          />
        </>
      )}
      {children}
      <TextArea
        label={label}
        hint={t("form.markdown.hint")}
        rows={rows}
        maxLength={maxLength}
        value={text}
        autoFocus={!heading}
        onChange={(event) => setText(event.target.value)}
        error={problems.text}
      />
      <FormProblem>{problems.form}</FormProblem>
      <div className="flex flex-wrap justify-end gap-2">
        <Key onClick={close}>{t("action.cancel")}</Key>
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({
              heading: heading && !head.trim() && heading.missing,
              text: required && !text.trim() && "form.text.missing",
            });
            await run(async () => {
              try {
                await onSave(text, warned, head.trim());
              } catch (error) {
                if (!(error instanceof Changed)) throw error;
                setWarned(true);
                show({ form: t("form.changed") });
                throw new Canceled();
              }
            });
            close();
          }}
        >
          {t(warned ? "action.overwrite" : "action.save")}
        </ActionKey>
      </div>
    </Form>
  );
}
