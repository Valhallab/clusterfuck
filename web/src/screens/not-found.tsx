import { Link } from "react-router";
import { useT } from "@/i18n/index.ts";
import { PATHS } from "@/shell/nav.ts";
import { Empty, Key, PageHead, Panel } from "@/ui/index.ts";
import { useTitle } from "./parts.tsx";

/** An address that leads nowhere, or a ticket or project that does not exist. */
export function NotFound() {
  const t = useT();
  useTitle(t("screen.notFound.title"));
  return (
    <>
      <PageHead title={t("screen.notFound.title")} />
      <Panel>
        <Empty
          title={t("screen.notFound.heading")}
          action={
            <Key asChild>
              <Link to={PATHS.overview}>{t("screen.notFound.back")}</Link>
            </Key>
          }
        >
          {t("screen.notFound.text")}
        </Empty>
      </Panel>
    </>
  );
}
