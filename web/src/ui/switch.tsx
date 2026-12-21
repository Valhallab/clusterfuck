import { Switch as RadixSwitch } from "radix-ui";
import { cx } from "./cx.ts";

export type SwitchProps = {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** Name of the setting, when no visible label is tied with `aria-labelledby`. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
};

/** An on/off switch. The thumb's position says the state, the accent only underlines it. */
export function Switch({ className, ...rest }: SwitchProps) {
  return (
    <RadixSwitch.Root
      className={cx(
        "well hit h-5.5 w-9.5 flex-none rounded-full transition-colors data-[state=checked]:bg-accent disabled:opacity-50",
        className,
      )}
      {...rest}
    >
      <RadixSwitch.Thumb className="key-face block size-4.5 translate-x-0.5 rounded-full transition-transform data-[state=checked]:translate-x-4.5" />
    </RadixSwitch.Root>
  );
}
