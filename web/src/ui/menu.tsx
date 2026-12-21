import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { createContext, type ReactNode, type RefObject, useContext, useRef } from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { useDialogHost } from "./dialog.tsx";
import { Key, type KeyProps } from "./key.tsx";

const ITEM =
  "flex min-h-8.5 cursor-pointer items-center gap-2.5 rounded-key-sm px-2.5 outline-none select-none data-highlighted:bg-row-hover data-highlighted:text-ink data-disabled:cursor-not-allowed data-disabled:opacity-50 coarse:min-h-11";

/**
 * A menu opened from a key. Non-modal on purpose: the modal mode of the library injects a style
 * element that the CSP forbids. Escape, arrows and type-ahead work as usual.
 */
export function Menu({
  children,
  ...rest
}: {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <DropdownMenu.Root modal={false} {...rest}>
      {children}
    </DropdownMenu.Root>
  );
}

/** The element that opens the menu: pass a `Key` (or any button) as the only child. */
export function MenuTrigger({ children }: { children: ReactNode }) {
  return <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>;
}

/** The action of the entry just chosen, kept until the menu is closed. */
const Chosen = createContext<RefObject<(() => void) | undefined> | null>(null);

export function MenuContent({
  children,
  align = "start",
  className,
}: {
  children: ReactNode;
  align?: "start" | "center" | "end";
  className?: string;
}) {
  const host = useDialogHost();
  const chosen = useRef<(() => void) | undefined>(undefined);
  return (
    <DropdownMenu.Portal container={host}>
      <DropdownMenu.Content
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className={cx(
          "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto rounded-card bg-panel p-1 text-ink-2 shadow-float",
          className,
        )}
        // The focus is back on the key by then: a window opened from here returns it there.
        onCloseAutoFocus={() => {
          if (chosen.current) queueMicrotask(chosen.current);
          chosen.current = undefined;
        }}
      >
        <Chosen value={chosen}>{children}</Chosen>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export type MenuItemProps = {
  children: ReactNode;
  icon?: ReactNode;
  /** Text at the end (a shortcut, a count). */
  note?: ReactNode;
  /** Runs once the menu is closed. */
  onSelect?: () => void;
  disabled?: boolean;
};

export function MenuItem({ children, icon, note, onSelect, disabled }: MenuItemProps) {
  const chosen = useContext(Chosen);
  return (
    <DropdownMenu.Item
      className={ITEM}
      disabled={disabled}
      onSelect={() => {
        if (chosen) chosen.current = onSelect;
      }}
    >
      {icon}
      <span className="flex-1">{children}</span>
      {note && <span className="font-mono text-mono text-ink-3">{note}</span>}
    </DropdownMenu.Item>
  );
}

/** The tick of a chosen entry; its place is kept when the entry is not chosen. */
function ItemTick() {
  return (
    <span className="grid size-4 place-items-center">
      <DropdownMenu.ItemIndicator>
        <Check aria-hidden />
      </DropdownMenu.ItemIndicator>
    </span>
  );
}

/** An entry that is ticked or not; the menu stays open so several can be changed. */
export function MenuCheckItem({
  children,
  icon,
  checked,
  onCheckedChange,
  disabled,
}: {
  children: ReactNode;
  icon?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.CheckboxItem
      className={ITEM}
      checked={checked}
      onCheckedChange={onCheckedChange}
      onSelect={(event) => event.preventDefault()}
      disabled={disabled}
    >
      {icon}
      <span className="flex-1">{children}</span>
      <ItemTick />
    </DropdownMenu.CheckboxItem>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-2xs font-medium text-ink-3">
      {children}
    </DropdownMenu.Label>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="mx-1 my-1 h-px bg-line" />;
}

export type SelectMenuProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode; icon?: ReactNode }[];
  /** Name of the choice ("Status"), read before the current value. */
  "aria-label": string;
  size?: KeyProps["size"];
  align?: "start" | "center" | "end";
  className?: string;
};

/** A one-of-many selector: a key that shows the current choice and opens the list. */
export function SelectMenu<T extends string>({
  value,
  onValueChange,
  options,
  size = "md",
  align,
  className,
  ...rest
}: SelectMenuProps<T>) {
  const t = useT();
  const current = options.find((o) => o.value === value);
  return (
    <Menu>
      <MenuTrigger>
        <Key size={size} className={cx("max-w-full min-w-0", className)}>
          <span className="sr-only">{t("label.before", { label: rest["aria-label"] })}</span>
          {current?.icon}
          <span className="truncate">{current?.label}</span>
          <ChevronDown aria-hidden className="text-ink-3" />
        </Key>
      </MenuTrigger>
      <MenuContent align={align}>
        <DropdownMenu.RadioGroup value={value} onValueChange={(next) => onValueChange(next as T)}>
          {options.map((option) => (
            <DropdownMenu.RadioItem key={option.value} value={option.value} className={ITEM}>
              {option.icon}
              <span className="flex-1">{option.label}</span>
              <ItemTick />
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </MenuContent>
    </Menu>
  );
}
