import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useT } from "@/i18n/index.ts";
import { cx, Key } from "@/ui/index.ts";

/** A long text cut after a dozen lines, with a key that shows the rest. */
export function Folded({ children }: { children: ReactNode }) {
  const t = useT();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!text.current) return;
    const watch = new ResizeObserver(([entry]) => {
      const limit = box.current && Number.parseFloat(getComputedStyle(box.current).maxHeight);
      // Open, there is no limit to compare with: the key stays.
      if (limit && entry) setLong(entry.contentRect.height > limit);
    });
    watch.observe(text.current);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div
        ref={box}
        id={id}
        // A link reached with the keyboard, or a word found, in the hidden part scrolls it: show it.
        onScroll={() => setOpen(true)}
        className={cx("overflow-hidden", !open && "max-h-66", !open && long && "mask-b-from-70%")}
      >
        <div ref={text} className="flow-root">
          {children}
        </div>
      </div>
      {long && (
        <Key
          size="sm"
          className="mt-3"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            // Closed again from far below: back to where the text starts.
            if (open) box.current?.scrollIntoView({ block: "nearest" });
            setOpen(!open);
          }}
        >
          {t(open ? "action.showLess" : "action.showAll")}
        </Key>
      )}
    </>
  );
}
