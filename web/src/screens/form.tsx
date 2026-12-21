/** Forms: Enter presses the main key, each refusal is shown where it can be fixed. */
import { type KeyboardEvent, type ReactNode, useCallback, useState } from "react";
import { type MessageKey, useT } from "@/i18n/index.ts";
import { ApiError } from "@/lib/api.ts";
import { Canceled, errorText } from "@/lib/errors.ts";
import { ErrorText } from "@/ui/index.ts";

/** Put it on the key that sends the form: Enter in a field presses it. */
export const MAIN = { "data-main": "" } as const;

function pressMain(form: Element): void {
  // In the form, or in the footer of its window.
  const key =
    form.querySelector<HTMLElement>("[data-main]") ??
    form.closest("dialog")?.querySelector<HTMLElement>("[data-main]");
  key?.click();
}

/**
 * The fields of a screen or a window. Its main key runs the action itself (it shows the progress),
 * so there is no submit button: Enter and password managers press that key.
 */
export function Form({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <form
      noValidate
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        pressMain(event.currentTarget);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        const field = event.target;
        const send =
          field instanceof HTMLInputElement
            ? true
            : field instanceof HTMLTextAreaElement && (event.ctrlKey || event.metaKey);
        if (!send) return;
        event.preventDefault();
        pressMain(event.currentTarget);
      }}
    >
      {children}
    </form>
  );
}

/**
 * The refusals of a form. `check` stops an action when a field is wrong; `run` sends it and shows
 * the server's refusal, next to the field its code belongs to (`fields`), otherwise under the form.
 */
export function useProblems<Field extends string>(
  fields: Readonly<Partial<Record<string, Field>>> = {},
) {
  const t = useT();
  type Problems = Partial<Record<Field | "form", string>>;
  const [problems, setProblems] = useState<Problems>({});
  const show = useCallback((next: Problems) => {
    setProblems(next);
    // To the first wrong field of this form, once its message is there to be read out.
    const form = document.activeElement?.closest("dialog, form") ?? document;
    requestAnimationFrame(() =>
      [...form.querySelectorAll<HTMLElement>("[aria-invalid=true]")]
        .find((field) => field.offsetParent !== null)
        ?.focus(),
    );
  }, []);
  return {
    problems,
    clear: () => setProblems({}),
    show,
    check(wrong: Partial<Record<Field, MessageKey | false>>) {
      const found = Object.entries(wrong).filter((entry): entry is [Field, MessageKey] =>
        Boolean(entry[1]),
      );
      if (found.length === 0) return;
      show(Object.fromEntries(found.map(([field, key]) => [field, t(key)])) as Problems);
      throw new Canceled();
    },
    async run<Result>(action: () => Promise<Result>): Promise<Result> {
      try {
        const result = await action();
        setProblems({});
        return result;
      } catch (error) {
        if (error instanceof Canceled) throw error;
        const field = error instanceof ApiError ? fields[error.code] : undefined;
        show({ [field ?? "form"]: errorText(t, error) } as Problems);
        throw error;
      }
    },
  };
}

/** The refusal that belongs to no field. */
export const FormProblem = ({ children }: { children?: string }) =>
  children ? <ErrorText className="my-3">{children}</ErrorText> : null;
