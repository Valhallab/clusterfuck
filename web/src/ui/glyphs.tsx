import { memo } from "react";
import type { Priority, TicketState } from "#shared/common.ts";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";

type GlyphProps = {
  /** Hide the glyph from assistive technology when its name is written right next to it. */
  decorative?: boolean;
  className?: string;
};

const RING = { cx: 7, cy: 7, r: 5.5, strokeWidth: 1.5, fill: "none" } as const;
const MARK = { strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/**
 * Ticket state as a 14 px glyph, named for assistive technology with the text of
 * `state.<state>` in the dictionary. Each state has its own shape, so the colour is never the only
 * cue: dashed ring, ring, half disc, three-quarter disc, check, cross, equals sign.
 */
export const StateGlyph = memo(function StateGlyph({
  state,
  decorative,
  className,
}: GlyphProps & { state: TicketState }) {
  const t = useT();
  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      className={cx("size-3.5 flex-none", className)}
      data-state={state}
      role="img"
      aria-hidden={decorative}
    >
      <title>{t(`state.${state}`)}</title>
      {state === "backlog" && <circle {...RING} className="stroke-ink-3" strokeDasharray="2 2.3" />}
      {state === "todo" && <circle {...RING} className="stroke-ink-2" />}
      {state === "in_progress" && (
        <>
          <circle {...RING} className="stroke-st-progress" />
          <path d="M7 3.6a3.4 3.4 0 0 1 0 6.8z" className="fill-st-progress" />
        </>
      )}
      {state === "in_review" && (
        <>
          <circle {...RING} className="stroke-st-review" />
          <path d="M7 3.6a3.4 3.4 0 1 1-3.4 3.4H7z" className="fill-st-review" />
        </>
      )}
      {state === "done" && (
        <>
          <circle cx="7" cy="7" r="6.2" className="fill-st-done" />
          <path d="M4.4 7.2l1.8 1.8 3.4-3.8" className="stroke-on-state" {...MARK} />
        </>
      )}
      {state === "canceled" && (
        <>
          <circle cx="7" cy="7" r="6.2" className="fill-ink-3" />
          <path d="M4.9 4.9l4.2 4.2M9.1 4.9l-4.2 4.2" className="stroke-panel" {...MARK} />
        </>
      )}
      {state === "duplicate" && (
        <>
          <circle cx="7" cy="7" r="6.2" className="fill-ink-3" />
          <path d="M4.4 5.6h5.2M4.4 8.4h5.2" className="stroke-panel" {...MARK} />
        </>
      )}
    </svg>
  );
});

const BARS = { low: 1, medium: 2, high: 3 } as const;

/** Priority as a 14 px glyph: a red square for urgent, one to three bars, three dots for none. */
export const PriorityGlyph = memo(function PriorityGlyph({
  priority,
  decorative,
  className,
}: GlyphProps & { priority: Priority }) {
  const t = useT();
  const name = t("priority.label", { priority: t(`priority.${priority}`).toLowerCase() });
  return (
    <svg
      viewBox="0 0 14 14"
      className={cx("size-3.5 flex-none text-ink-2", className)}
      data-priority={priority}
      role="img"
      aria-hidden={decorative}
    >
      <title>{name}</title>
      {priority === "urgent" && (
        <>
          <rect x="1" y="1" width="12" height="12" rx="3.5" className="fill-st-urgent" />
          <path
            d="M7 3.8v3.9"
            className="stroke-on-state"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle cx="7" cy="10.1" r="1" className="fill-on-state" />
        </>
      )}
      {priority === "none" &&
        [3, 7, 11].map((x) => (
          <circle key={x} cx={x} cy="10.6" r="1.1" fill="currentColor" opacity=".55" />
        ))}
      {(priority === "low" || priority === "medium" || priority === "high") &&
        [0, 1, 2].map((i) => (
          <rect
            key={i}
            x={2 + i * 4}
            y={9 - i * 3}
            width="2.6"
            height={3 + i * 3}
            rx="1"
            fill="currentColor"
            opacity={i < BARS[priority] ? 1 : 0.25}
          />
        ))}
    </svg>
  );
});
