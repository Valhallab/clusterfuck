import { X } from "lucide-react";
import { Link } from "react-router";
import { useT } from "@/i18n/index.ts";
import { dismiss, useNotices } from "@/lib/notices.ts";
import { Key, Led } from "@/ui/index.ts";

/** The short messages, above the tab bar on phones, at the bottom right elsewhere. */
export function Notices() {
  const t = useT();
  const notices = useNotices();
  return (
    <div
      aria-live="polite"
      className="messages fixed right-5 bottom-5 z-50 grid w-90 max-w-[calc(100vw-1.5rem)] gap-2 phone:right-3 phone:bottom-[calc(84px+env(safe-area-inset-bottom))]"
    >
      {notices.map((notice) => (
        <div
          key={notice.id}
          className="flex items-center gap-2.5 rounded-card bg-panel py-2 pr-2 pl-3 text-ink shadow-float"
        >
          <Led state={notice.tone === "done" ? "live" : "work"} />
          <p className="min-w-0 flex-1">
            {notice.text}{" "}
            {notice.link && (
              <Link
                to={notice.link.to}
                onClick={() => dismiss(notice.id)}
                className="font-medium text-ink underline underline-offset-2"
              >
                {notice.link.label}
              </Link>
            )}
          </p>
          <Key size="sm" iconOnly aria-label={t("action.close")} onClick={() => dismiss(notice.id)}>
            <X aria-hidden />
          </Key>
        </div>
      ))}
    </div>
  );
}
