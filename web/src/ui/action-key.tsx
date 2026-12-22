import { ArrowRight, Check, LoaderCircle } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from "react";
import { cx } from "./cx.ts";
import { type KeySize, keyClass } from "./key.tsx";

export type ActionState = "idle" | "pending" | "success" | "error";

export type ActionKeyProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type"> & {
  /** Runs on press, with the key itself. Return the promise: the key stays busy until it settles. */
  onAction: (key: HTMLButtonElement) => unknown;
  /** Called when `onAction` throws or rejects; the key shows `errorLabel`. */
  onActionError?: (error: unknown) => void;
  /** Label while the action runs (default: the idle label). */
  pendingLabel?: ReactNode;
  /** Label once it succeeded (default: the idle label). */
  successLabel?: ReactNode;
  /** Label after a failure, until the next press: say what went wrong and that a press retries. */
  errorLabel?: ReactNode;
  /** Milliseconds before returning to idle after a success. 0 stays on the success label. */
  resetAfter?: number;
  /** Change it to return to idle from any state. */
  resetKey?: unknown;
  /** Idle icon, at the end of the key (default: an arrow). `null` for none. */
  icon?: ReactNode;
  size?: KeySize;
  /** Called on every state change. */
  onStateChange?: (state: ActionState) => void;
  ref?: Ref<HTMLButtonElement>;
};

/**
 * The main action key: one async action, its progress and its result on the key itself.
 * A sheen spreads from the press point (CSS only). This is the only place with that effect.
 */
export function ActionKey({
  onAction,
  onActionError,
  pendingLabel,
  successLabel,
  errorLabel,
  resetAfter = 1800,
  resetKey,
  icon,
  size = "md",
  onStateChange,
  className,
  children,
  onPointerDown,
  ...rest
}: ActionKeyProps) {
  const [state, setState] = useState<ActionState>("idle");
  const run = useRef(0);
  const sheen = useRef<HTMLSpanElement>(null);

  const report = useRef(onStateChange);
  report.current = onStateChange;
  useEffect(() => report.current?.(state), [state]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resetting is tied to resetKey alone
  useEffect(() => {
    run.current++;
    setState("idle");
  }, [resetKey]);

  useEffect(() => {
    if (state !== "success" || resetAfter <= 0) return;
    const timer = setTimeout(() => setState("idle"), resetAfter);
    return () => clearTimeout(timer);
  }, [state, resetAfter]);

  async function press(key: HTMLButtonElement) {
    if (state === "pending") return;
    const mine = ++run.current;
    setState("pending");
    try {
      await onAction(key);
      if (mine === run.current) setState("success");
    } catch (error) {
      if (mine !== run.current) return;
      setState("error");
      onActionError?.(error);
    }
  }

  function placeSheen(event: PointerEvent<HTMLButtonElement>) {
    onPointerDown?.(event);
    const box = event.currentTarget.getBoundingClientRect();
    const span = sheen.current;
    if (!span) return;
    span.style.setProperty("--press-x", `${event.clientX - box.left}px`);
    span.style.setProperty("--press-y", `${event.clientY - box.top}px`);
    // Restart the animation on each press.
    span.removeAttribute("data-run");
    void span.offsetWidth;
    span.setAttribute("data-run", "");
  }

  const label =
    state === "pending"
      ? (pendingLabel ?? children)
      : state === "success"
        ? (successLabel ?? children)
        : state === "error"
          ? (errorLabel ?? children)
          : children;
  const mark =
    state === "pending" ? (
      <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
    ) : state === "success" ? (
      <Check aria-hidden />
    ) : icon === undefined ? (
      <ArrowRight aria-hidden />
    ) : (
      icon
    );

  return (
    <button
      type="button"
      data-state={state}
      aria-busy={state === "pending" || undefined}
      aria-disabled={state === "pending" || undefined}
      className={cx(keyClass("primary", size), "isolate", className)}
      onClick={(event) => press(event.currentTarget)}
      onPointerDown={placeSheen}
      {...rest}
    >
      <span ref={sheen} aria-hidden className="action-sheen" />
      <span>{label}</span>
      {mark}
      <span role="status" className="sr-only">
        {state === "idle" ? "" : label}
      </span>
    </button>
  );
}
