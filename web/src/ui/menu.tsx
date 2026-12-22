import { Check, ChevronDown, ChevronRight, Minus } from "lucide-react";
import { DropdownMenu, ContextMenu as RightClickMenu } from "radix-ui";
import {
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useRef,
} from "react";
import { useT } from "@/i18n/index.ts";
import { cx } from "./cx.ts";
import { useDialogHost } from "./dialog.tsx";
import { Key, type KeyProps } from "./key.tsx";

const ITEM =
  "flex min-h-8.5 cursor-pointer items-center gap-2.5 rounded-key-sm px-2.5 outline-none select-none data-highlighted:bg-row-hover data-highlighted:text-ink data-disabled:cursor-not-allowed data-disabled:opacity-50 coarse:min-h-11";

const CONTENT = "z-50 min-w-44 overflow-y-auto rounded-card bg-panel p-1 text-ink-2 shadow-float";

/**
 * The parts both kinds of menu are made of. The entries below read them here, so one list of
 * entries serves the menu of a key and the menu of a right-click.
 */
type Parts = Pick<
  typeof DropdownMenu,
  | "Item"
  | "CheckboxItem"
  | "ItemIndicator"
  | "Label"
  | "Separator"
  | "RadioGroup"
  | "RadioItem"
  | "Sub"
  | "SubTrigger"
  | "SubContent"
  | "Portal"
>;
const PartsOf = createContext<Parts>(DropdownMenu);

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

function useChosen() {
  const chosen = useRef<(() => void) | undefined>(undefined);
  return {
    chosen,
    // The focus is back on the key by then: a window opened from here returns it there.
    onCloseAutoFocus: () => {
      if (chosen.current) queueMicrotask(chosen.current);
      chosen.current = undefined;
    },
  };
}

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
  const { chosen, onCloseAutoFocus } = useChosen();
  return (
    <DropdownMenu.Portal container={host}>
      <DropdownMenu.Content
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className={cx(CONTENT, "max-h-(--radix-dropdown-menu-content-available-height)", className)}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <Chosen value={chosen}>{children}</Chosen>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

/**
 * The same menu, opened where the pointer is by a right-click on the child, or by a long press
 * on a touch screen. It takes the place of the browser's own menu there: keep in `menu` what
 * people look for in it (opening a link in a new tab, copying it).
 */
export function ContextArea({ menu, children }: { menu: ReactNode; children: ReactNode }) {
  const host = useDialogHost();
  const { chosen, onCloseAutoFocus } = useChosen();
  return (
    <RightClickMenu.Root modal={false}>
      <RightClickMenu.Trigger asChild>{children}</RightClickMenu.Trigger>
      <RightClickMenu.Portal container={host}>
        <RightClickMenu.Content
          collisionPadding={8}
          className={cx(CONTENT, "max-h-(--radix-context-menu-content-available-height)")}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <PartsOf value={RightClickMenu}>
            <Chosen value={chosen}>{menu}</Chosen>
          </PartsOf>
        </RightClickMenu.Content>
      </RightClickMenu.Portal>
    </RightClickMenu.Root>
  );
}

export type MenuItemProps = {
  children: ReactNode;
  icon?: ReactNode;
  /** Text at the end (a shortcut, a count). */
  note?: ReactNode;
  /** Runs once the menu is closed. */
  onSelect?: () => void;
  /** A link element (`<a href="..." target="_blank" />`): the entry is that link. */
  link?: ReactElement;
  disabled?: boolean;
};

export function MenuItem({ children, icon, note, onSelect, link, disabled }: MenuItemProps) {
  const chosen = useContext(Chosen);
  const { Item } = useContext(PartsOf);
  const content = (
    <>
      {icon}
      <span className="flex-1">{children}</span>
      {note && <span className="font-mono text-mono text-ink-3">{note}</span>}
    </>
  );
  return (
    <Item
      asChild={Boolean(link)}
      className={cx(ITEM, link && "text-inherit no-underline")}
      disabled={disabled}
      onSelect={() => {
        if (chosen) chosen.current = onSelect;
      }}
    >
      {link ? cloneElement(link, undefined, content) : content}
    </Item>
  );
}

/** The tick of a chosen entry; its place is kept when the entry is not chosen. */
function ItemTick({ mixed }: { mixed?: boolean }) {
  const { ItemIndicator } = useContext(PartsOf);
  return (
    <span className="grid size-4 place-items-center">
      <ItemIndicator>{mixed ? <Minus aria-hidden /> : <Check aria-hidden />}</ItemIndicator>
    </span>
  );
}

/**
 * An entry that is ticked or not; the menu stays open so several can be changed. `mixed` is for
 * an entry about several things at once, when only some of them have it.
 */
export function MenuCheckItem({
  children,
  icon,
  checked,
  onCheckedChange,
  disabled,
}: {
  children: ReactNode;
  icon?: ReactNode;
  checked: boolean | "mixed";
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const { CheckboxItem } = useContext(PartsOf);
  return (
    <CheckboxItem
      className={ITEM}
      checked={checked === "mixed" ? "indeterminate" : checked}
      onCheckedChange={onCheckedChange}
      onSelect={(event) => event.preventDefault()}
      disabled={disabled}
    >
      {icon}
      <span className="flex-1">{children}</span>
      <ItemTick mixed={checked === "mixed"} />
    </CheckboxItem>
  );
}

export type MenuOption<T extends string> = { value: T; label: ReactNode; icon?: ReactNode };

/** Entries of which a single one is chosen, or none when `value` is not one of them. */
export function MenuOptions<T extends string>({
  value,
  onValueChange,
  options,
}: {
  value: T | undefined;
  onValueChange: (value: T) => void;
  options: readonly MenuOption<T>[];
}) {
  const { RadioGroup, RadioItem } = useContext(PartsOf);
  return (
    <RadioGroup value={value} onValueChange={(next) => onValueChange(next as T)}>
      {options.map((option) => (
        <RadioItem key={option.value} value={option.value} className={ITEM}>
          {option.icon}
          <span className="flex-1">{option.label}</span>
          <ItemTick />
        </RadioItem>
      ))}
    </RadioGroup>
  );
}

/** An entry that opens a second list beside the menu. */
export function MenuSub({
  icon,
  label,
  children,
}: {
  icon?: ReactNode;
  label: ReactNode;
  children: ReactNode;
}) {
  const { Sub, SubTrigger, SubContent, Portal } = useContext(PartsOf);
  const host = useDialogHost();
  return (
    <Sub>
      <SubTrigger className={cx(ITEM, "data-[state=open]:bg-row-hover")}>
        {icon}
        <span className="flex-1">{label}</span>
        <ChevronRight aria-hidden className="text-ink-3" />
      </SubTrigger>
      <Portal container={host}>
        <SubContent
          sideOffset={6}
          alignOffset={-4}
          collisionPadding={8}
          // As wide as the menu on a phone, where it covers it (see `.menu-sub`).
          className={cx(
            CONTENT,
            "menu-sub max-h-[min(24rem,calc(100dvh-1rem))] phone:min-w-[calc(var(--entry)+0.5rem)]",
          )}
        >
          {children}
        </SubContent>
      </Portal>
    </Sub>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  const { Label } = useContext(PartsOf);
  return <Label className="px-2.5 pt-1.5 pb-1 text-2xs font-medium text-ink-3">{children}</Label>;
}

export function MenuSeparator() {
  const { Separator } = useContext(PartsOf);
  return <Separator className="mx-1 my-1 h-px bg-line" />;
}

/** The key of a menu that chooses: it shows the current choice. `label` is read before it. */
export function SelectKey({
  label,
  className,
  children,
  ...rest
}: Omit<KeyProps, "aria-label"> & { label: string }) {
  const t = useT();
  return (
    <Key className={cx("max-w-full min-w-0", className)} {...rest}>
      <span className="sr-only">{t("label.before", { label })}</span>
      {children}
      <ChevronDown aria-hidden className="text-ink-3" />
    </Key>
  );
}

export type SelectMenuProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly MenuOption<T>[];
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
  const current = options.find((o) => o.value === value);
  return (
    <Menu>
      <MenuTrigger>
        <SelectKey size={size} label={rest["aria-label"]} className={className}>
          {current?.icon}
          <span className="truncate">{current?.label}</span>
        </SelectKey>
      </MenuTrigger>
      <MenuContent align={align}>
        <MenuOptions value={value} onValueChange={onValueChange} options={options} />
      </MenuContent>
    </Menu>
  );
}
