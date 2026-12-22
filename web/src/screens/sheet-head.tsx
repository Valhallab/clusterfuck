import { Archive, ArchiveRestore, Ellipsis, Link as LinkIcon, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/index.ts";
import { copyLink } from "@/lib/clipboard.ts";
import {
  DocTitle,
  Key,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/ui/index.ts";
import { rich, When } from "./parts.tsx";

/** The top of a ticket or a project: its title, the key that edits it and the menu of the rest. */
export function SheetHead({
  title,
  path,
  archivedAt,
  change,
  onEdit,
  children,
}: {
  title: string;
  /** Its address, for the link to copy. */
  path: string;
  archivedAt: string | null;
  change: (change: {
    patch: { archived: boolean };
    preview: { archivedAt: string | null };
  }) => void;
  onEdit: () => void;
  /** More entries of the menu. */
  children?: ReactNode;
}) {
  const t = useT();
  const archived = archivedAt !== null;
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <DocTitle>{title}</DocTitle>
        </div>
        <Key size="sm" onClick={onEdit}>
          <Pencil aria-hidden />
          <span className="phone:sr-only">{t("action.edit")}</span>
        </Key>
        <Menu>
          <MenuTrigger>
            <Key size="sm" iconOnly aria-label={t("ticket.actions")}>
              <Ellipsis aria-hidden />
            </Key>
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem icon={<LinkIcon aria-hidden />} onSelect={() => void copyLink(t, path)}>
              {t("ticket.copyLink")}
            </MenuItem>
            {children}
            <MenuSeparator />
            <MenuItem
              icon={archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
              onSelect={() =>
                change({
                  patch: { archived: !archived },
                  preview: { archivedAt: archived ? null : new Date().toISOString() },
                })
              }
            >
              {t(archived ? "ticket.unarchive" : "ticket.archive")}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {archivedAt !== null && (
        <p className="mb-3 text-ink-3">
          {rich(t("ticket.archived"), { date: <When at={archivedAt} /> })}
        </p>
      )}
    </>
  );
}
