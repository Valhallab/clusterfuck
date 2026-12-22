import { KeyRound } from "lucide-react";
import { useState } from "react";
import { useT } from "@/i18n/index.ts";
import { api } from "@/lib/api.ts";
import { signWithPasskey } from "@/lib/webauthn.ts";
import { Key, type KeyProps } from "@/ui/index.ts";

/** Asks the server for a challenge, the device to sign it, and sends the answer. */
export async function passkeyAnswer<Result>(options: string, path: string): Promise<Result> {
  const challenge = await api.post<{ options: PublicKeyCredentialRequestOptionsJSON }>(options);
  return api.post<Result>(path, { response: await signWithPasskey(challenge.options) });
}

/** The key that runs `passkeyAnswer`. */
export function PasskeyKey<Result>({
  options,
  path,
  onSigned,
  onError,
  ...rest
}: Omit<KeyProps, "onError" | "onClick"> & {
  /** Path that gives the challenge. */
  options: string;
  /** Path that takes the signed answer. */
  path: string;
  onSigned: (result: Result) => void;
  onError: (error: unknown) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Key
      size="lg"
      className="w-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          onSigned(await passkeyAnswer<Result>(options, path));
        } catch (error) {
          onError(error);
        } finally {
          setBusy(false);
        }
      }}
      {...rest}
    >
      <KeyRound aria-hidden />
      {t("signIn.passkey")}
    </Key>
  );
}
