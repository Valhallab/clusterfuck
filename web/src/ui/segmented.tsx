import { ToggleGroup } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export type SegmentedProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly {
    value: T;
    label: ReactNode;
    /** What the segment is called when its label is a picture: it is then as narrow as a key. */
    name?: string;
  }[];
  /** Name of the choice for assistive technology, e.g. "Period". */
  "aria-label": string;
  /** Take the full width, each segment equal (the phone layout of page headers). */
  fill?: boolean;
  className?: string;
};

/** A row of segments in a well, one of them pressed in. Arrow keys move between segments. */
export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  fill,
  className,
  ...rest
}: SegmentedProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // A segment cannot be switched off: one is always chosen.
      onValueChange={(next) => next && onValueChange(next as T)}
      className={cx("well rounded-seg p-0.75", fill ? "flex w-full" : "inline-flex", className)}
      {...rest}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          aria-label={option.name}
          title={option.name}
          className={cx(
            "hit h-7 rounded-key-sm font-medium whitespace-nowrap text-ink-2",
            option.name ? "grid w-8 place-items-center coarse:w-10" : "px-3",
            "data-[state=on]:key-face data-[state=on]:text-ink",
            fill && "flex-1",
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
