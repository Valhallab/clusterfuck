import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { Monitor, Smartphone } from "lucide-react";
import type { AuthEvent, SessionInfo } from "#shared/auth.ts";
import { type MessageKey, useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { deviceName, readAgent } from "@/lib/device.ts";
import { Field, Key, Panel, PanelHeader } from "@/ui/index.ts";
import { useRemoval } from "../confirm-removal.tsx";
import { Mono, MoreKey, When } from "../parts.tsx";
import { refreshAccess, sessionsQuery } from "./queries.ts";

const refreshSessions = () => refreshAccess(sessionsQuery);

/** The browsers signed in now: close one, or all the others. */
export function Sessions({ sessions }: { sessions: readonly SessionInfo[] }) {
  const t = useT();
  const removal = useRemoval();
  // This browser first, then the last seen.
  const sorted = [...sessions].sort(
    (a, b) => Number(b.current) - Number(a.current) || (a.lastSeenAt < b.lastSeenAt ? 1 : -1),
  );
  return (
    <Panel>
      <PanelHeader title={t("sessions.title")}>
        {sessions.length > 1 && (
          <Key
            size="sm"
            onClick={() =>
              removal.ask({
                title: t("sessions.closeOthers.title"),
                text: t("sessions.closeOthers.text"),
                action: t("sessions.closeOthers"),
                run: async () => {
                  await api.delete("/auth/sessions");
                  await refreshSessions();
                },
              })
            }
          >
            {t("sessions.closeOthers")}
          </Key>
        )}
      </PanelHeader>
      {sorted.map((session) => {
        const { system } = readAgent(session.userAgent ?? "");
        const name = deviceName(session.userAgent ?? "") ?? t("sessions.unknown");
        const phone = system === "iPhone" || system === "Android";
        return (
          <Field
            key={session.id}
            icon={phone ? <Smartphone aria-hidden /> : <Monitor aria-hidden />}
            label={name}
            hint={
              <>
                {session.current ? t("sessions.current") : <When at={session.lastSeenAt} />}
                {session.ip && (
                  <>
                    {" · "}
                    <Mono>{session.ip}</Mono>
                  </>
                )}
              </>
            }
          >
            {!session.current && (
              <Key
                size="sm"
                aria-label={t("sessions.close.named", { name })}
                onClick={() =>
                  removal.ask({
                    title: t("sessions.close.title", { name }),
                    text: t("sessions.close.text"),
                    action: t("sessions.close"),
                    run: async () => {
                      await api.delete(`/auth/sessions/${session.id}`);
                      await refreshSessions();
                    },
                  })
                }
              >
                {t("sessions.close")}
              </Key>
            )}
          </Field>
        );
      })}
      {removal.window}
    </Panel>
  );
}

type Log = UseInfiniteQueryResult<InfiniteData<{ events: AuthEvent[] }>>;

/** Ways to sign in, as the server writes them in the log. A name (a passkey, a token) stays. */
const WAYS: Record<string, MessageKey> = {
  passkey: "log.way.passkey",
  totp: "log.way.totp",
  password: "log.way.password",
  recovery: "log.way.recovery",
  "password+totp": "log.way.totp",
  "password+recovery": "log.way.recovery",
  enrollment: "log.way.enrollment",
};
const NAMED: readonly AuthEvent["kind"][] = [
  "passkey_added",
  "passkey_removed",
  "token_created",
  "token_revoked",
];
function detailOf(t: ReturnType<typeof useT>, { kind, detail }: AuthEvent): string | null {
  if (!detail || NAMED.includes(kind)) return detail;
  const others = /^(\d+) others$/.exec(detail)?.[1];
  if (others) return t.plural("log.others", Number(others));
  return WAYS[detail] ? t(WAYS[detail]) : null;
}

/** Sign-ins, refusals and changes of access, the latest first. */
export function AccessLog({ log }: { log: Log }) {
  const t = useT();
  const events = log.data?.pages.flatMap((page) => page.events) ?? [];
  return (
    <Panel>
      <PanelHeader title={t("log.title")} />
      <ul>
        {events.map((event) => {
          const detail = detailOf(t, event);
          return (
            <li
              key={event.id}
              className="flex items-baseline gap-2.5 border-b border-line py-2 last:border-0"
            >
              <span className="min-w-0 flex-1">
                {t(`log.${event.kind}` as MessageKey)}
                {detail && <span className="text-ink-3"> ({detail})</span>}
              </span>
              <span className="flex flex-none items-baseline gap-2.5 phone:flex-col phone:items-end phone:gap-0">
                {event.ip && <Mono className="text-ink-3">{event.ip}</Mono>}
                <span className="w-24 text-right text-xs text-ink-3">
                  <When at={event.at} />
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <MoreKey query={log} label={t("ticket.older")} className="mt-3" />
    </Panel>
  );
}
