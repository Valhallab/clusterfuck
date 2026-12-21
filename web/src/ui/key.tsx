import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "./cx.ts";

export type KeyVariant = "plain" | "primary" | "dark";
export type KeySize = "sm" | "md" | "lg";

export type KeyProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** `plain` (default), `primary` (accent, one per view) or `dark`. */
  variant?: KeyVariant;
  /** Height 28, 34 (default) or 40 px. */
  size?: KeySize;
  /** Square key holding only an icon: give it an `aria-label`. */
  iconOnly?: boolean;
  /** Give the key's look to the child element instead (a router link, for instance). */
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

const FACE: Record<KeyVariant, string> = {
  plain: "key-face text-ink",
  primary: "key-face-accent",
  dark: "key-face-dark",
};
const SIZE: Record<KeySize, string> = {
  sm: "h-7 gap-1.5 rounded-key-sm font-medium",
  md: "h-8.5 gap-2 rounded-key font-key",
  lg: "h-10 gap-2 rounded-key font-key",
};
const PADDING: Record<KeySize, string> = { sm: "px-2.5", md: "px-3.25", lg: "px-4" };
const SQUARE: Record<KeySize, string> = { sm: "w-7", md: "w-8.5", lg: "w-10" };

/** Classes of a key, for the rare element that cannot be a `Key`. */
export function keyClass(variant: KeyVariant = "plain", size: KeySize = "md", iconOnly = false) {
  return cx(
    "pressable hit inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap no-underline",
    FACE[variant],
    SIZE[size],
    iconOnly ? SQUARE[size] : PADDING[size],
  );
}

/** A raised key: the button of the interface. */
export function Key({
  variant,
  size,
  iconOnly,
  asChild,
  className,
  type = "button",
  ...rest
}: KeyProps) {
  const classes = cx(keyClass(variant, size, iconOnly), className);
  if (asChild) return <Slot.Root className={classes} {...rest} />;
  return <button type={type} className={classes} {...rest} />;
}
