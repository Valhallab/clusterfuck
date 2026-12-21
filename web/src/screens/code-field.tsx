import { useT } from "@/i18n/index.ts";
import { TextField, type TextFieldProps } from "@/ui/index.ts";

/** The 6-digit code field; phones offer the code by themselves. */
export function CodeField(props: Omit<TextFieldProps, "label"> & { label?: string }) {
  const t = useT();
  return (
    <TextField
      label={t("field.code")}
      mono
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={9}
      {...props}
    />
  );
}
