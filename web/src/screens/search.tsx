import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useId, useState } from "react";
import { useNavigate } from "react-router";
import { useT } from "@/i18n/index.ts";
import { MAX } from "@/lib/constants.ts";
import { errorText } from "@/lib/errors.ts";
import { searchQuery } from "@/lib/query.ts";
import { marked, reason, searchWords } from "@/lib/search-text.ts";
import { useSettled } from "@/lib/settled.ts";
import { ticketPath } from "@/shell/nav.ts";
import { cx, Dialog, ErrorText, Kbd, SearchField, StateGlyph } from "@/ui/index.ts";
import { Mono } from "./parts.tsx";

/** A text with the letters that were typed marked in it. */
function Typed({ text, words }: { text: string; words: readonly string[] }) {
  return marked(text, words).map((part, i) =>
    part.typed ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed text
      <mark key={i} className="rounded-xs bg-ink/14 text-inherit">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

/** The search of every ticket and comment; an exact identifier comes first. */
export default function Search({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const list = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const q = useSettled(text.trim(), 150);
  const { data = [], error, isFetching, isPlaceholderData } = useQuery(searchQuery(q));
  const hits = q ? data : [];
  const words = searchWords(q);
  const active = hits[Math.min(at, hits.length - 1)];
  const go = (key: string) => {
    onClose();
    void navigate(ticketPath(key));
  };
  const move = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step && hits.length > 0) {
      event.preventDefault();
      const next = (Math.min(at, hits.length - 1) + step + hits.length) % hits.length;
      setAt(next);
      document.getElementById(`${list}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && active && text.trim() === q && !isPlaceholderData) {
      event.preventDefault();
      go(active.key);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t("action.search")}
      size="md"
      fullOnPhone
      steady
      head={
        <SearchField
          label={t("search.label")}
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={list}
          aria-activedescendant={active ? `${list}-${hits.indexOf(active)}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX.search}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
          onKeyDown={move}
        />
      }
      footer={
        <p className="mr-auto flex items-center gap-1.5 text-xs text-ink-3 coarse:hidden">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("search.keys.move")}
          <Kbd>Enter</Kbd>
          {t("search.keys.open")}
        </p>
      }
    >
      <div aria-busy={isFetching}>
        {error && q && <ErrorText>{errorText(t, error)}</ErrorText>}
        {/* One column for the identifiers, as wide as the longest: every title starts at the
            same place. */}
        <div
          id={list}
          role="listbox"
          aria-label={t("search.results")}
          className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5"
        >
          {hits.map((hit, i) => {
            const why = reason(hit.title, hit.snippet, words);
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the focus and has the keys
              <div
                key={hit.key}
                id={`${list}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={hit === active}
                onClick={() => go(hit.key)}
                onPointerMove={() => setAt(i)}
                className={cx(
                  "col-span-3 grid cursor-pointer scroll-my-1 grid-cols-subgrid items-baseline rounded-key-sm px-2.5 py-2.5 coarse:py-3.5",
                  hit === active && "bg-row-hover",
                )}
              >
                <StateGlyph state={hit.state} className="translate-y-0.5 self-start" />
                <Mono className="text-ink-3">{hit.key}</Mono>
                <span className="min-w-0">
                  <span className="line-clamp-2 font-medium phone:line-clamp-3">
                    <Typed text={hit.title} words={words} />
                  </span>
                  {why && (
                    <span className="mt-0.5 line-clamp-1 text-xs text-ink-3 phone:line-clamp-2 [&>mark]:text-ink-2">
                      <Typed text={why} words={words} />
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        <p role="status" className={cx("px-2.5 py-2 text-ink-3", hits.length > 0 && "sr-only")}>
          {!q
            ? t("search.hint")
            : hits.length > 0
              ? t.plural("search.count", hits.length)
              : !isFetching && !error && t("search.none")}
        </p>
      </div>
    </Dialog>
  );
}
