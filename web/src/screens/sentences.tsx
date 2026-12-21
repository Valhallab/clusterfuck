/** What was done, in a sentence: the history of a ticket, the activity of the agents. */
import type { ReactNode } from "react";
import type { Activity } from "#shared/activity.ts";
import type { Priority, TicketState } from "#shared/common.ts";
import type { MessageKey, useT } from "@/i18n/index.ts";
import { shortDay } from "@/lib/time.ts";
import { rich } from "./parts.tsx";

type T = ReturnType<typeof useT>;

/** The stored link text: "blocks NV-2". */
const LINKS: Record<string, MessageKey> = {
  blocks: "link.blocks",
  blocked_by: "link.blocked_by",
  duplicate_of: "link.duplicate_of",
  duplicated_by: "link.duplicated_by",
  related: "link.related",
};

/**
 * "moved {what} from To do to In progress": the verb and its object, without the author. `what` is
 * "the ticket" in its own history, its identifier elsewhere.
 */
export function sentence(t: T, item: Activity, what: ReactNode, now: number): ReactNode {
  const { old, new: next } = item;
  const strong = (text: string) => <span className="text-ink-2">{text}</span>;
  const say = (key: MessageKey, values: Record<string, ReactNode> = {}) =>
    rich(t(key), { what, ...values });
  const changed = (key: MessageKey, value = "") =>
    say("did.changed", { detail: t(key, { value }) });
  switch (item.kind) {
    case "created":
    case "project_created":
      return say("did.created");
    case "state":
      return say("did.moved", {
        from: strong(old ? t(`state.${old as TicketState}`) : ""),
        to: strong(next ? t(`state.${next as TicketState}`) : ""),
      });
    case "priority":
      return changed("did.priority", next ? t(`priority.${next as Priority}`).toLowerCase() : "");
    case "project":
      return next ? changed("did.project", next) : changed("did.project.none", old ?? "");
    case "milestone":
      return next ? changed("did.milestone", next) : changed("did.milestone.none", old ?? "");
    case "assignee":
      return next ? say("did.assigned", { to: strong(next) }) : say("did.unassigned");
    case "title":
      return say("did.renamed");
    case "description":
      return changed("did.description");
    case "agent_notes":
      return changed("did.agentNotes");
    case "parent":
      return next ? changed("did.parent", next) : changed("did.parent.none");
    case "due_date":
      return next
        ? changed("did.dueDate", shortDay(t.language, next, now))
        : changed("did.dueDate.none");
    case "git_branch":
      return next ? changed("did.branch", next) : changed("did.branch.none");
    case "archived":
      return say(next === "true" ? "did.archived" : "did.unarchived");
    case "label_added":
      return changed("did.label.added", next ?? "");
    case "label_removed":
      return changed("did.label.removed", old ?? "");
    case "link_added":
    case "link_removed": {
      const [kind = "", key = ""] = (next ?? old ?? "").split(" ");
      const link = LINKS[kind] ? `${t(LINKS[kind]).toLowerCase()} ${key}` : key;
      return changed(item.kind === "link_added" ? "did.link.added" : "did.link.removed", link);
    }
    case "attachment_added":
      return changed("did.attachment.added", next ?? "");
    case "attachment_removed":
      return changed("did.attachment.removed", old ?? "");
    case "comment":
      return say("did.commented");
    case "request_opened":
      return say("did.asked");
    case "request_answered":
      return say("did.answered");
    case "request_withdrawn":
      return say("did.withdrew");
    default:
      return say("did.updated");
  }
}
