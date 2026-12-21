// The glass rendering of the main action key. Loaded on demand, with its style sheet, only by
// browsers that can draw it: see `main-action-key.tsx`.
import "./glass.css";
import { ArrowRight } from "lucide-react";
import { cx } from "../cx.ts";
import type { MainActionKeyProps } from "../main-action-key.tsx";
import { GlassActionButton } from "./vendor/glass-action-button.tsx";

export default function GlassKey({
  resetAfter = 1800,
  className,
  children,
  ...rest
}: MainActionKeyProps) {
  return (
    <GlassActionButton
      material="tinted"
      // 40 px high, like the large plain key it replaces: the page does not move.
      size="md"
      resetAfter={resetAfter}
      icon={<ArrowRight aria-hidden />}
      // The glass takes the key's own background and shades it by about an eighth: starting from
      // the light end of the accent brings it back to the accent, with the ink still readable.
      className={cx("hit justify-center bg-accent-hi text-accent-ink", className)}
      {...rest}
    >
      {children}
    </GlassActionButton>
  );
}
