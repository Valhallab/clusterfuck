import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/ui/index.ts";

/** Something the "+" creates. `note`: its shortcut, at the end of the line. */
export type ShellCreation = {
  icon: LucideIcon;
  label: string;
  note?: ReactNode;
  onSelect?: () => void;
};

/** The menu of the "+"; `children` is its key. */
export default function CreateMenu({
  creations,
  children,
}: {
  creations: readonly ShellCreation[];
  children: ReactElement;
}) {
  return (
    <Menu>
      <MenuTrigger>{children}</MenuTrigger>
      <MenuContent align="end">
        {creations.map((creation) => (
          <MenuItem
            key={creation.label}
            icon={<creation.icon aria-hidden />}
            note={creation.note}
            onSelect={creation.onSelect}
          >
            {creation.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
