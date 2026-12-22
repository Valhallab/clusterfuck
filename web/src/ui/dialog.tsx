import { X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { Key } from "./key.tsx";

const Host = createContext<HTMLElement | null>(null);
/** The window around a component: what it opens on top (a menu) must go inside, not in the body. */
export const useDialogHost = () => useContext(Host);

export type DialogProps = {
  open: boolean;
  /** Called with `false` when the person closes it (Escape, the cross, a click outside). */
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** One or two sentences under the title. */
  description?: ReactNode;
  /** Stays in place above what scrolls: the field of a search. */
  head?: ReactNode;
  /** Keeps its height (24 rem, less on a small screen) whatever is in it: results come and go. */
  steady?: boolean;
  children?: ReactNode;
  /** Keys at the bottom, the main action last. */
  footer?: ReactNode;
  /** Width: 400 px (default) or 560 px. Always fits the screen on phones. */
  size?: "sm" | "md";
  /** The whole screen on phones, for a form or a search. */
  fullOnPhone?: boolean;
};

/**
 * A modal window. Built on the browser's own `<dialog>`: it traps the focus, closes on Escape,
 * returns the focus to the opener, and needs no injected style (the CSP forbids them).
 * It starts on the element marked `data-initial-focus`, otherwise on its first field.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  head,
  steady,
  children,
  footer,
  size = "sm",
  fullOnPhone,
}: DialogProps) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const pressedOutside = useRef(false);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  const titleId = useId();
  const descriptionId = useId();
  const t = useT();

  // Before the paint, and closed before the element leaves the page: that is what gives the focus
  // back to the opener.
  useLayoutEffect(() => {
    if (!dialog || !open) return;
    let shown = true;
    // Escape pressed twice, or the back key of a phone, closes the element whatever `onCancel`
    // says: report it, and show it again when the screen keeps it open (a secret shown once).
    // Not when this effect closes it: nobody asked for that.
    const closed = () => {
      if (dialog.open) return;
      change.current(false);
      requestAnimationFrame(() => {
        if (shown && !dialog.open) dialog.showModal();
      });
    };
    dialog.addEventListener("close", closed);
    dialog.showModal();
    const start =
      dialog.querySelector<HTMLElement>("[data-initial-focus]") ??
      dialog.querySelector<HTMLElement>("input, textarea");
    start?.focus();
    return () => {
      shown = false;
      dialog.removeEventListener("close", closed);
      dialog.close();
      // The opener is gone (the entry of a menu): stay in the screen, not at its very top.
      if (document.activeElement === document.body)
        document.getElementById("main")?.focus({ preventScroll: true });
    };
  }, [dialog, open]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard closes with Escape (onCancel)
    <dialog
      ref={setDialog}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={cx(
        "dialog raised rounded-panel p-0 text-ink shadow-float",
        size === "md" ? "w-140" : "w-100",
        fullOnPhone &&
          "phone:m-0 phone:h-dvh phone:max-h-none phone:w-screen phone:max-w-none phone:rounded-none",
      )}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      // The backdrop is the dialog element itself. Selecting a text and letting go outside is not a
      // press on it.
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      <div
        className={cx(
          "flex max-h-[calc(100dvh-2rem)] flex-col p-5 phone:p-4",
          fullOnPhone && "phone:h-full phone:max-h-none",
        )}
      >
        <header className="mb-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-xl leading-tight font-medium tracking-tight">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-ink-3">
                {description}
              </p>
            )}
          </div>
          <Key
            size="sm"
            iconOnly
            aria-label={t("action.close")}
            onClick={() => onOpenChange(false)}
          >
            <X aria-hidden />
          </Key>
        </header>
        {head && <div className="mb-2">{head}</div>}
        {children && (
          // Positioned: a text for screen readers only is absolute, and would otherwise stand
          // outside what scrolls here and make the window itself scroll.
          <div
            className={cx(
              "relative -mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1",
              steady && "basis-96",
            )}
          >
            <Host value={dialog}>{children}</Host>
          </div>
        )}
        {footer && <footer className="mt-4 flex flex-wrap justify-end gap-2">{footer}</footer>}
      </div>
    </dialog>
  );
}
