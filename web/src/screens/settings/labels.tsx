import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Label } from "#shared/labels.ts";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { labelsQuery, queryClient, refreshTickets } from "@/lib/query.ts";
import { Empty, Key, Panel, PanelHeader, Row, RowMeta, Rows, Tag } from "@/ui/index.ts";
import { useFrame } from "../actions.ts";
import { useRemoval } from "../confirm-removal.tsx";
import { LabelWindow, labelPath } from "../label-window.tsx";

/** The labels every space shares: add, change, delete. */
export function Labels() {
  const t = useT();
  const frame = useFrame();
  // Read again each time: it counts the tickets, which change without the labels.
  const { data: labels } = useQuery({ ...labelsQuery, refetchOnMount: "always" });
  const [changed, setChanged] = useState<Label | null>(null);
  const removal = useRemoval();
  if (!labels) return null;
  return (
    <Panel>
      <PanelHeader title={t("field.labels")}>
        <Key size="sm" onClick={() => frame.add({ what: "label" })}>
          <Plus aria-hidden />
          {t("action.newLabel")}
        </Key>
      </PanelHeader>
      {labels.length === 0 ? (
        <Empty title={t("labels.none")}>{t("labels.text")}</Empty>
      ) : (
        <Rows>
          {labels.map((label) => (
            <Row key={label.name} phone="inline">
              <span className="min-w-0 flex-1">
                <Tag color={label.color} className="max-w-full text-sm font-medium text-ink">
                  <span className="truncate">{label.name}</span>
                </Tag>
                {label.description && (
                  <span className="block truncate text-xs text-ink-3">{label.description}</span>
                )}
              </span>
              <RowMeta>{t.plural("tickets.several", label.ticketCount)}</RowMeta>
              <span className="flex flex-none gap-1.5 coarse:gap-3">
                <Key
                  size="sm"
                  iconOnly
                  aria-label={t("labels.edit.named", { name: label.name })}
                  onClick={() => setChanged(label)}
                >
                  <Pencil aria-hidden />
                </Key>
                <Key
                  size="sm"
                  iconOnly
                  aria-label={t("action.delete.named", { name: label.name })}
                  onClick={() =>
                    removal.ask({
                      title: t("action.delete.title", { name: label.name }),
                      text: t.plural("labels.delete.text", label.ticketCount),
                      action: t("action.delete"),
                      run: async () => {
                        await api.delete(labelPath(label.name));
                        refreshTickets();
                        await queryClient.invalidateQueries(labelsQuery);
                      },
                    })
                  }
                >
                  <Trash2 aria-hidden />
                </Key>
              </span>
            </Row>
          ))}
        </Rows>
      )}
      {changed && <LabelWindow label={changed} onClose={() => setChanged(null)} />}
      {removal.window}
    </Panel>
  );
}
