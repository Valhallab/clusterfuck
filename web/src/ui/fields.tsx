import { Check, CircleAlert, Minus, Search } from "lucide-react";
import {
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useId,
  useRef,
  useState,
} from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { Kbd } from "./marks.tsx";

export type FieldProps = {
  /** Icon before the text. */
  icon?: ReactNode;
  label: ReactNode;
  hint?: ReactNode;
  /** The control: a `Switch`, a `Key`, a `Segmented`... */
  children?: ReactNode;
  /** `id` given to the label text, to name the control with `aria-labelledby`. */
  labelId?: string;
  className?: string;
};

/** A settings line: a name, a hint and a control at the end. Lines are separated by hairlines. */
export function Field({ icon, label, hint, children, labelId, className }: FieldProps) {
  return (
    <div
      className={cx(
        "flex items-center gap-3 border-b border-line py-2.75 first:pt-0 last:border-0 last:pb-0 phone:flex-wrap",
        className,
      )}
    >
      {icon}
      <div className="min-w-0 flex-1 phone:min-w-37.5">
        <b id={labelId} className="block font-semibold">
          {label}
        </b>
        {hint && <small className="text-xs text-ink-3">{hint}</small>}
      </div>
      {children}
    </div>
  );
}

type Described = {
  label: ReactNode;
  hint?: ReactNode;
  /** What is wrong and how to fix it. Shown under the field and read out. */
  error?: ReactNode;
};

/** What went wrong and how to fix it, read out when it appears. */
export function ErrorText({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      id={id}
      role="alert"
      className={cx(
        "flex items-start gap-1.5 text-xs text-danger [&>svg]:mt-px [&>svg]:size-3.5 [&>svg]:flex-none",
        className,
      )}
    >
      <CircleAlert aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Described({
  id,
  label,
  hint,
  error,
  children,
}: Described & { id: string; children: ReactNode }) {
  return (
    <div className="mb-3 last:mb-0">
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <ErrorText id={`${id}-error`} className="mt-1.5">
          {error}
        </ErrorText>
      )}
    </div>
  );
}

const describedBy = (id: string, hint: unknown, error: unknown) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

const INPUT =
  "well block w-full rounded-key px-3 text-ink placeholder:text-ink-3 aria-invalid:outline-2 aria-invalid:outline-danger disabled:opacity-50";

export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> &
  Described & {
    /** Monospace text (codes, tokens, identifiers). */
    mono?: boolean;
    /** A small key at the end of the field, over it (show the password). */
    end?: ReactNode;
    ref?: Ref<HTMLInputElement>;
  };

/** A labelled one-line text input, engraved. 16 px text on phones so the browser does not zoom. */
export function TextField({ label, hint, error, mono, end, className, ...rest }: TextFieldProps) {
  const id = useId();
  const input = (
    <input
      id={id}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, hint, error)}
      className={cx(
        INPUT,
        "h-10 coarse:h-11",
        mono && "font-mono",
        Boolean(end) && "pr-11",
        className,
      )}
      {...rest}
    />
  );
  return (
    <Described id={id} label={label} hint={hint} error={error}>
      {end ? (
        <div className="relative">
          {input}
          <span className="absolute inset-y-0 right-0 flex w-11 items-center justify-center">
            {end}
          </span>
        </div>
      ) : (
        input
      )}
    </Described>
  );
}

/** The days a field takes. Without them, a browser accepts a year of six digits. */
const DAY_LIMITS = { min: "2000-01-01", max: "2099-12-31" } as const;

/** A labelled day: `YYYY-MM-DD`, or empty. */
export const DateField = (props: Omit<TextFieldProps, "type" | "min" | "max">) => (
  <TextField type="date" {...DAY_LIMITS} {...props} />
);

export type DateInputProps = {
  /** `YYYY-MM-DD`, or `null` for none. */
  value: string | null;
  onValueChange: (day: string | null) => void;
  "aria-label": string;
};

/**
 * A day in a line of properties, engraved. A day picked in the browser's calendar counts at once;
 * a typed one goes through other days on the way (year 2, 20, 202): it counts once the field is
 * left, or on Enter.
 */
export function DateInput({ value, onValueChange, ...rest }: DateInputProps) {
  const [text, setText] = useState(value ?? "");
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value ?? "");
  }
  const typing = useRef(false);
  const settle = (input: HTMLInputElement) => {
    typing.current = false;
    // Half a date, or a day out of the limits: back to the one it had.
    if (!input.validity.valid) {
      input.value = value ?? "";
      setText(value ?? "");
    } else if (input.value !== (value ?? "")) onValueChange(input.value || null);
  };
  return (
    <input
      type="date"
      {...DAY_LIMITS}
      value={text}
      onPointerDown={() => {
        typing.current = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") settle(event.currentTarget);
        else typing.current = true;
      }}
      onChange={(event) => {
        setText(event.target.value);
        if (!typing.current) settle(event.target);
      }}
      onBlur={(event) => settle(event.target)}
      className={cx(
        "well h-7 min-w-0 rounded-key-sm px-2 font-mono text-mono coarse:my-1.5 coarse:h-11",
        text ? "text-ink" : "text-ink-3",
      )}
      {...rest}
    />
  );
}

export type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> &
  Described & { ref?: Ref<HTMLTextAreaElement> };

/** A labelled multi-line text input. */
export function TextArea({ label, hint, error, className, rows = 4, ...rest }: TextAreaProps) {
  const id = useId();
  return (
    <Described id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cx(INPUT, "min-h-20 resize-y py-2.5 leading-normal", className)}
        {...rest}
      />
    </Described>
  );
}

export type SearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Name of the field for assistive technology; also the placeholder when none is given. */
  label: string;
  ref?: Ref<HTMLInputElement>;
};

/** A search or filter input, engraved, with its magnifier. */
export function SearchField({ label, className, placeholder, ...rest }: SearchFieldProps) {
  return (
    <label
      className={cx(
        "field-box well flex h-8.5 items-center gap-2 rounded-key px-2.5 text-ink-3 coarse:h-11",
        className,
      )}
    >
      <Search aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        className="min-w-0 flex-1 self-stretch bg-transparent text-ink outline-none placeholder:text-ink-3"
        {...rest}
      />
    </label>
  );
}

/** The search entry of the sidebar: looks like the field, opens the search when pressed. */
export function SearchTrigger({
  label,
  shortcut,
  onClick,
  className,
}: {
  label?: string;
  shortcut?: string;
  onClick?: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "well hit flex h-8.5 w-full items-center gap-2 rounded-key px-2.5 text-left text-ink-3",
        className,
      )}
    >
      <Search aria-hidden />
      <span className="flex-1">{label ?? t("action.search")}</span>
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </button>
  );
}

export type CheckBoxProps = {
  checked: boolean;
  /** Only some of what the box stands for is chosen: a dash instead of the tick. */
  mixed?: boolean;
  /** The click is given too: a list reads its Shift key to tick a whole range. */
  onCheckedChange: (checked: boolean, event: MouseEvent<HTMLInputElement>) => void;
  /** What the box selects: there is no visible label. */
  "aria-label": string;
};

/** A box to tick, engraved; lit in the accent once ticked. */
export function CheckBox({ checked, mixed = false, onCheckedChange, ...rest }: CheckBoxProps) {
  return (
    <span className="check-box hit size-4 flex-none">
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = mixed;
        }}
        // A click, not a change: it carries the Shift key.
        onClick={(event) => onCheckedChange(!checked, event)}
        readOnly
        className="peer absolute -inset-1.5 z-10 m-0 cursor-pointer opacity-0 coarse:-inset-3.5"
        {...rest}
      />
      <span
        aria-hidden
        className="well grid size-4 place-items-center rounded-chip text-transparent peer-checked:bg-accent peer-checked:text-accent-ink peer-checked:shadow-none peer-indeterminate:text-ink-2 [&>svg.lucide]:size-3 [&>svg.lucide]:stroke-[2.75]"
      >
        {mixed ? <Minus /> : <Check />}
      </span>
    </span>
  );
}
