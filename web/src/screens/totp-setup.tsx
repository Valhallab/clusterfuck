import { useT } from "@/i18n/index.ts";
import { QrCode } from "./qr-code.tsx";
import { CopyKey } from "./secret-text.tsx";

export type TotpSecret = { secret: string; uri: string };

/** What an authenticator application needs: the QR code to scan, or the secret to type. */
export function TotpSetup({ totp }: { totp: TotpSecret }) {
  const t = useT();
  return (
    <div className="mb-4 grid justify-items-center gap-3">
      <QrCode text={totp.uri} label={t("totp.qr")} />
      <div className="grid w-full gap-1.5">
        <p className="text-xs text-ink-3">{t("totp.secret")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 font-mono text-mono text-ink select-all">
            {totp.secret.replace(/(.{4})(?=.)/g, "$1 ")}
          </code>
          <CopyKey text={totp.secret} />
        </div>
      </div>
    </div>
  );
}
