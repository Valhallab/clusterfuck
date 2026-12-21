import { RadioGroup, Slider } from "radix-ui";
import type { CSSProperties } from "react";
import { HUE_STOPS } from "@/styles/accent.ts";
import { cx } from "./cx.ts";

export type SwatchesProps = {
  /** Chosen colour (`#RRGGBB`), or a value that matches no option when a free colour is in use. */
  value: string;
  onValueChange: (color: string) => void;
  options: readonly { color: string; label: string }[];
  "aria-label": string;
  className?: string;
};

/** Round colour chips, one chosen. Arrow keys move the choice. */
export function Swatches({ value, onValueChange, options, className, ...rest }: SwatchesProps) {
  return (
    <RadioGroup.Root
      value={value}
      onValueChange={onValueChange}
      orientation="horizontal"
      className={cx("flex items-center gap-2.25 coarse:gap-4.5", className)}
      {...rest}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.color}
          value={option.color}
          aria-label={option.label}
          title={option.label}
          style={{ "--swatch": option.color } as CSSProperties}
          className="hit size-6.5 rounded-full bg-(--swatch) shadow-swatch data-[state=checked]:outline-2 data-[state=checked]:outline-offset-3 data-[state=checked]:outline-ink"
        />
      ))}
    </RadioGroup.Root>
  );
}

const HUE_TRACK = `linear-gradient(90deg, ${HUE_STOPS.join(", ")})`;

export type HueSliderProps = {
  /** Position on the track, 0 to 1 (see `hueColor` and `huePosition`). */
  value: number;
  onValueChange: (position: number) => void;
  "aria-label": string;
  /** What a screen reader says for the current position (the colour's hex code, for instance). */
  valueText?: string;
  className?: string;
};

/** A colour track with a raised thumb, for a free accent colour. */
export function HueSlider({ value, onValueChange, valueText, className, ...rest }: HueSliderProps) {
  return (
    <Slider.Root
      min={0}
      max={1000}
      step={5}
      value={[Math.round(value * 1000)]}
      onValueChange={([next]) => next !== undefined && onValueChange(next / 1000)}
      className={cx(
        "relative flex h-5 w-30 touch-none items-center select-none coarse:h-11",
        className,
      )}
    >
      <Slider.Track
        style={{ background: HUE_TRACK }}
        className="h-3 flex-1 rounded-hot shadow-well"
      />
      <Slider.Thumb
        aria-label={rest["aria-label"]}
        aria-valuetext={valueText}
        className="key-face hit block h-5 w-2.5 rounded-[4px]"
      />
    </Slider.Root>
  );
}
