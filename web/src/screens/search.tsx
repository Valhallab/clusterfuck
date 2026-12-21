import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useId, useState } from "react";
import { useNavigate } from "react-router";
import { useT } from "@/i18n/index.ts";
import { MAX } from "@/lib/constants.ts";
import { errorText } from "@/lib/errors.ts";
import { searchQuery } from "@/lib/query.ts";
import { useSettled } from "@/lib/settled.ts";
import { ticketPath } from "@/shell/nav.ts";
import { cx, Dialog, ErrorText, Kbd, SearchField, StateGlyph } from "@/ui/index.ts";
import { Mono } from "./parts.tsx";

/** An excerpt whose matches the server wrote between brackets. */
function Snippet({ text }: { text: string }) {
  return (
    <span className="line-clamp-2 text-xs text-ink-3">
      {text.split(/(\[[^[\]]+\])/).map((part, i) =>
        i % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed text
          <mark key={i} className="bg-transparent font-semibold text-ink">
            {part.slice(1, -1)}
          </mark>
        ) : (
          part
        ),
      )}
    </span>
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
    <Dialog open onOpenChange={onClose} title={t("action.search")} size="md" fullOnPhone>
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
      <div className="mt-3 min-h-72" aria-busy={isFetching}>
        {error && q && <ErrorText>{errorText(t, error)}</ErrorText>}
        <div id={list} role="listbox" aria-label={t("search.results")} className="grid gap-0.5">
          {hits.map((hit, i) => (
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
                "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-key-sm px-2.5 py-2",
                hit === active && "bg-row-hover",
              )}
            >
              <StateGlyph state={hit.state} className="mt-0.75" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <Mono className="flex-none text-ink-3">{hit.key}</Mono>
                  <span className="min-w-0 font-medium">{hit.title}</span>
                </span>
                {hit.snippet && <Snippet text={hit.snippet} />}
              </span>
            </div>
          ))}
        </div>
        <p role="status" className={cx("px-2.5 py-2 text-ink-3", hits.length > 0 && "sr-only")}>
          {!q
            ? t("search.hint")
            : hits.length > 0
              ? t.plural("search.count", hits.length)
              : !isFetching && !error && t("search.none")}
        </p>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-3 coarse:hidden">
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd>
        {t("search.keys.move")}
        <Kbd>Enter</Kbd>
        {t("search.keys.open")}
      </p>
    </Dialog>
  );
}
