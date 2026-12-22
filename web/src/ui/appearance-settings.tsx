import { Monitor, Moon, Sun } from "lucide-react";
import { type ReactNode, useId } from "react";
import { LANGUAGE_NAMES, LANGUAGES, useT } from "@/i18n/index.ts";
import { ACCENT_PRESETS, hueColor, huePosition } from "@/styles/accent.ts";
import {
  type LanguageChoice,
  setPendingTheme,
  type ThemeChoice,
  useAppearance,
} from "@/styles/appearance.ts";
import { Field } from "./fields.tsx";
import { Segmented } from "./segmented.tsx";
import { HueSlider, Swatches } from "./swatches.tsx";

/** The "Theme" settings line: light, dark or as the system. Applies at once. */
export function ThemeField() {
  const t = useT();
  const { theme, setTheme } = useAppearance();
  const options: readonly { value: ThemeChoice; label: string }[] = [
    { value: "light", label: t("appearance.theme.light") },
    { value: "dark", label: t("appearance.theme.dark") },
    { value: "system", label: t("appearance.theme.system") },
  ];
  return (
    <Field label={t("appearance.theme")} hint={t("appearance.theme.hint")}>
      <Segmented
        aria-label={t("appearance.theme")}
        value={theme}
        onValueChange={setTheme}
        options={options}
      />
    </Field>
  );
}

/**
 * The same choice as three small keys, for the sign-in screen: nobody is signed in there, so the
 * choice also waits for the account that signs in next.
 */
export function ThemeSwitch() {
  const t = useT();
  const { theme, setTheme } = useAppearance();
  const options: readonly { value: ThemeChoice; label: ReactNode; name: string }[] = [
    { value: "light", label: <Sun aria-hidden />, name: t("appearance.theme.light") },
    { value: "dark", label: <Moon aria-hidden />, name: t("appearance.theme.dark") },
    { value: "system", label: <Monitor aria-hidden />, name: t("appearance.theme.system") },
  ];
  return (
    <Segmented
      aria-label={t("appearance.theme")}
      value={theme}
      onValueChange={(next) => {
        setPendingTheme(next);
        setTheme(next);
      }}
      options={options}
    />
  );
}

/** The two accent settings lines: the five presets and a free colour. Applies at once. */
export function AccentFields() {
  const t = useT();
  const { accent, setAccent } = useAppearance();
  const hueLabel = useId();
  return (
    <>
      <Field label={t("appearance.accent")} hint={t("appearance.accent.hint")}>
        <Swatches
          aria-label={t("appearance.accent")}
          value={accent}
          onValueChange={setAccent}
          options={ACCENT_PRESETS.map((p) => ({
            color: p.color,
            label: t(`appearance.accent.${p.id}`),
          }))}
        />
      </Field>
      <Field label={t("appearance.custom")} hint={t("appearance.custom.hint")} labelId={hueLabel}>
        <HueSlider
          aria-label={t("appearance.custom")}
          value={huePosition(accent)}
          valueText={accent}
          onValueChange={(position) => setAccent(hueColor(position))}
        />
      </Field>
    </>
  );
}

/** The "Language" settings line: as the browser, or one of the interface languages. */
export function LanguageField() {
  const t = useT();
  const { language, setLanguage } = useAppearance();
  const options: readonly { value: LanguageChoice; label: string }[] = [
    { value: "system", label: t("appearance.language.system") },
    ...LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] })),
  ];
  return (
    <Field label={t("appearance.language")} hint={t("appearance.language.hint")}>
      <Segmented
        aria-label={t("appearance.language")}
        value={language}
        onValueChange={setLanguage}
        options={options}
      />
    </Field>
  );
}
