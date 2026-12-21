import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useT } from "@/i18n/index.ts";
import { requestsQuery } from "@/lib/query.ts";
import { Chip, Empty, NeedList, PageHead, Panel, PanelHeader } from "@/ui/index.ts";
import { Unread, useTitle } from "./parts.tsx";
import { RequestCard } from "./request-card.tsx";

/** Everything the agents asked: what still waits, then what was answered. */
export default function Inbox() {
  const t = useT();
  const open = useQuery(requestsQuery("open"));
  const answered = useQuery(requestsQuery("answered"));
  const list = useRef<HTMLElement>(null);
  useTitle(t("nav.inbox"));
  return (
    <>
      <PageHead title={t("nav.inbox")} subtitle={t("inbox.subtitle")} />
      {open.data ? (
        <section ref={list} tabIndex={-1} aria-label={t("inbox.open")} className="outline-none">
          <Panel>
            <PanelHeader
              title={t("inbox.open")}
              aside={open.data.length > 0 && <Chip>{open.data.length}</Chip>}
            />
            {open.data.length === 0 ? (
              <Empty title={t("inbox.none")}>{t("inbox.none.text")}</Empty>
            ) : (
              <NeedList>
                {open.data.map((request) => (
                  <RequestCard
                    key={request.id}
                    request={request}
                    onAnswered={() => list.current?.focus({ preventScroll: true })}
                  />
                ))}
              </NeedList>
            )}
          </Panel>
        </section>
      ) : (
        <Unread query={open} />
      )}
      {answered.data && answered.data.length > 0 && (
        <Panel className="mt-4">
          <PanelHeader title={t("inbox.answered")} />
          <NeedList>
            {answered.data.map((request) => (
              <RequestCard key={request.id} request={request} />
            ))}
          </NeedList>
        </Panel>
      )}
    </>
  );
}
