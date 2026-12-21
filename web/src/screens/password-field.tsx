import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useT } from "@/i18n/index.ts";
import { PASSWORD_MIN } from "@/lib/constants.ts";
import { Key, TextField, type TextFieldProps } from "@/ui/index.ts";

/** A new password and its rules, checked before anything is sent. */
export const passwordProblem = (password: string) =>
  password.length < PASSWORD_MIN && ("form.password.short" as const);

/** A password, hidden until its key shows it: what was typed can be checked. */
export function PasswordField(props: Omit<TextFieldProps, "type" | "end">) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...props}
      type={shown ? "text" : "password"}
      spellCheck={false}
      autoCapitalize="none"
      end={
        <Key
          size="sm"
          iconOnly
          aria-label={t("password.show")}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Key>
      }
    />
  );
}
