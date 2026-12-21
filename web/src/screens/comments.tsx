import { Pencil } from "lucide-react";
import { useState } from "react";
import type { Comment } from "#shared/comments.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { useReport } from "@/lib/changes.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { useAccount } from "@/lib/session.ts";
import { ActivityEvent, Avatar, Key, ReplyBox } from "@/ui/index.ts";
import { initials, Markdown, nameOf, When, Who } from "./parts.tsx";
import { TextEditor } from "./text-editor.tsx";

/** The comments with one added, or replaced once corrected. */
export const withComment = (comments: readonly Comment[], comment: Comment): Comment[] =>
  comments.some((item) => item.id === comment.id)
    ? comments.map((item) => (item.id === comment.id ? comment : item))
    : [...comments, comment];

/** A comment; its author can correct it. */
export function CommentEntry({
  comment,
  onChanged,
}: {
  comment: Comment;
  onChanged: (comment: Comment) => void;
}) {
  const t = useT();
  const account = useAccount();
  const [editing, setEditing] = useState(false);
  const edited = Date.parse(comment.updatedAt) - Date.parse(comment.createdAt) > 1_000;
  return (
    <ActivityEvent
      who={<Who actor={comment.author} />}
      name={nameOf(comment.author, comment.authorLabel)}
      when={
        <span className="inline-flex items-center gap-1.5">
          <When at={comment.createdAt} />
          {edited && <span>{t("comment.edited")}</span>}
          {comment.author.id === account?.actorId && !editing && (
            <Key
              size="sm"
              iconOnly
              className="-my-1"
              aria-label={t("comment.edit")}
              onClick={() => setEditing(true)}
            >
              <Pencil aria-hidden />
            </Key>
          )}
        </span>
      }
    >
      {editing ? (
        <TextEditor
          draft={`comment ${comment.id}`}
          label={t("field.comment")}
          value={comment.body}
          required
          rows={4}
          maxLength={MAX.comment}
          onClose={() => setEditing(false)}
          onSave={async (body) =>
            onChanged(await api.patch<Comment>(apiPath(`/comments/${comment.id}`), { body }))
          }
        />
      ) : (
        <Markdown text={comment.body} />
      )}
    </ActivityEvent>
  );
}

/** The box that adds a comment to a ticket or a project (`path`). */
export function CommentBox({ path, onAdded }: { path: string; onAdded: (c: Comment) => void }) {
  const account = useAccount();
  const report = useReport();
  const [text, setText, clear] = useDraft(`comment on ${path}`, "");
  const [busy, setBusy] = useState(false);
  return (
    <ReplyBox
      who={account && <Avatar initials={initials(account.name)} />}
      value={text}
      onValueChange={setText}
      maxLength={MAX.comment}
      busy={busy}
      onSubmit={async () => {
        setBusy(true);
        try {
          const added = await api.post<Comment>(apiPath(`${path}/comments`), { body: text });
          clear();
          onAdded(added);
        } catch (error) {
          report(error);
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
