import { Reply } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { OwnerRequest } from "#shared/requests.ts";
import { useT } from "@/i18n/index.ts";
import { type Answer, sendAnswer, useReport } from "@/lib/changes.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { notify } from "@/lib/notices.ts";
import { ticketPath } from "@/shell/nav.ts";
import { Key, NeedCard, ReplyBox } from "@/ui/index.ts";
import { Markdown, nameOf, When } from "./parts.tsx";

const link = (key: string, text: string, className: string) => (
  <Link to={ticketPath(key)} className={`hit text-inherit underline-offset-2 ${className}`}>
    {text}
  </Link>
);

export type RequestCardProps = {
  request: OwnerRequest;
  /** On its own ticket: the ticket is not named again. */
  onTicket?: boolean;
  /** Called once the server has the answer; the card is about to leave the list. */
  onAnswered?: () => void;
};

/** A question an agent asks: one press on a choice answers it, or a few words. */
export function RequestCard({ request, onTicket, onAnswered }: RequestCardProps) {
  const t = useT();
  const report = useReport();
  const [text, setText, clear] = useDraft(`answer ${request.id}`, "");
  const [writing, setWriting] = useState(text !== "");
  const [sending, setSending] = useState<string | null>(null);
  const { answer, choices } = request;
  const name = nameOf(request.askedBy, request.askedLabel);

  const send = async (reply: Answer) => {
    if (sending !== null) return;
    setSending(reply.choice ?? "");
    try {
      await sendAnswer(request, reply);
      clear();
      notify({ tone: "done", text: t("request.sent", { ticket: request.ticket }) });
      onAnswered?.();
    } catch (error) {
      report(error);
      setSending(null);
    }
  };

  return (
    <NeedCard
      id={onTicket ? name : link(request.ticket, request.ticket, "no-underline hover:underline")}
      tag={!onTicket && <span>{name}</span>}
      when={<When at={request.askedAt} />}
      title={
        onTicket
          ? t(request.state === "open" ? "request.open" : "request.closed")
          : link(request.ticket, request.ticketTitle, "no-underline hover:underline")
      }
    >
      <Markdown text={request.question} />
      {request.state === "open" && (
        <>
          <div className="mt-2.5 flex flex-wrap gap-2 coarse:gap-3">
            {choices?.map((choice) => (
              <Key
                key={choice}
                size="sm"
                disabled={sending !== null}
                aria-busy={sending === choice || undefined}
                className="h-auto min-h-7 max-w-full shrink py-1 text-left whitespace-normal"
                onClick={() => void send({ choice })}
              >
                {choice}
              </Key>
            ))}
            {!writing && (
              <Key size="sm" disabled={sending !== null} onClick={() => setWriting(true)}>
                <Reply aria-hidden />
                {t(choices ? "request.otherAnswer" : "request.reply")}
              </Key>
            )}
          </div>
          {writing && (
            <div className="mt-2.5">
              <ReplyBox
                autoFocus={text === ""}
                label={t("request.write")}
                value={text}
                onValueChange={setText}
                onSubmit={() => void send({ text })}
                busy={sending !== null}
                maxLength={MAX.answer}
              />
            </div>
          )}
        </>
      )}
      {answer && (
        <p className="mt-2 border-t border-line pt-2 text-ink">
          <span className="text-ink-3">
            {request.closedBy
              ? t("request.answeredBy", { name: request.closedBy.name })
              : t("request.answered")}
          </span>{" "}
          <span className="font-medium whitespace-pre-line">
            {[answer.choice, answer.text].filter(Boolean).join("\n")}
          </span>
        </p>
      )}
      {request.state === "withdrawn" && <p className="mt-2 text-ink-3">{t("request.withdrawn")}</p>}
    </NeedCard>
  );
}
