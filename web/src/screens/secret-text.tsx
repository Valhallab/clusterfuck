/** What is shown once: recovery codes, the secret of a token. */
import { Check, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/index.ts";
import { copyText, saveText } from "@/lib/clipboard.ts";
import { Key } from "@/ui/index.ts";

/** Copies a text and says it on the key. */
export function CopyKey({ text, label }: { text: string; label?: string }) {
  const t = useT();
  const [result, setResult] = useState<"copied" | "refused" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Key
      size="sm"
      onClick={async () => {
        setResult((await copyText(text)) ? "copied" : "refused");
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setResult(null), 2_000);
      }}
    >
      {result === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span role="status">{result ? t(`copy.${result}`) : (label ?? t("copy.action"))}</span>
    </Key>
  );
}

/** The ten recovery codes, to keep somewhere else. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const t = useT();
  const text = codes.join("\n");
  return (
    <>
      <ul
        // Left out of the pictures the glass takes of the page: a secret is not copied anywhere.
        data-glass-skip=""
        className="well grid grid-cols-[repeat(auto-fit,minmax(20ch,1fr))] gap-x-4 gap-y-1.5 rounded-card p-3.5 font-mono text-ink select-all"
      >
        {codes.map((code) => (
          <li key={code} className="whitespace-nowrap">
            {code}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <CopyKey text={text} label={t("recovery.copy")} />
        <Key size="sm" onClick={() => saveText("clusterfuck-recovery-codes.txt", `${text}\n`)}>
          <Download aria-hidden />
          {t("recovery.download")}
        </Key>
      </div>
    </>
  );
}
