import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useEffect, useId } from "react";
import { useLocation } from "react-router";
import { useT } from "@/i18n/index.ts";
import { useReport } from "@/lib/changes.ts";
import { signOut } from "@/lib/session.ts";
import { setSingleKeys, useSingleKeys } from "@/lib/shortcuts.ts";
import {
  AccentFields,
  Field,
  Grid,
  Key,
  LanguageField,
  PageHead,
  Panel,
  PanelHeader,
  Switch,
  ThemeField,
} from "@/ui/index.ts";
import { Problem, useTitle, Waiting } from "../parts.tsx";
import { AccessLog, Sessions } from "./access.tsx";
import { Labels } from "./labels.tsx";
import { accountQuery, eventsQuery, sessionsQuery, tokensQuery } from "./queries.ts";
import { Security } from "./security.tsx";
import { Tokens } from "./tokens.tsx";

function Appearance() {
  const t = useT();
  const keys = useSingleKeys();
  const label = useId();
  return (
    <Panel>
      <PanelHeader title={t("settings.appearance")} />
      <ThemeField />
      <AccentFields />
      <Field
        label={t("settings.keys")}
        hint={t("settings.keys.hint")}
        labelId={label}
        className="coarse:hidden"
      >
        <Switch aria-labelledby={label} checked={keys} onCheckedChange={setSingleKeys} />
      </Field>
      <LanguageField />
    </Panel>
  );
}

/** Appearance, ways to sign in, open sessions, access log, tokens of the agents. */
export default function Settings() {
  const t = useT();
  const report = useReport();
  const { hash } = useLocation();
  const account = useQuery(accountQuery);
  const sessions = useQuery(sessionsQuery);
  const tokens = useQuery(tokensQuery);
  const events = useInfiniteQuery(eventsQuery);
  useTitle(t("nav.settings"));
  const reads = [account, sessions, tokens, events];
  const failed = reads.find((read) => read.isError && !read.data);
  const ready = account.data && sessions.data && tokens.data && events.data;

  // `/settings#tokens` goes to the tokens, once they are there.
  useEffect(() => {
    if (ready && hash === "#tokens") document.getElementById("tokens")?.scrollIntoView();
  }, [ready, hash]);

  return (
    <>
      <PageHead title={t("nav.settings")} subtitle={t("settings.subtitle")}>
        <Key onClick={() => void signOut().catch(report)}>
          <LogOut aria-hidden />
          {t("settings.signOut")}
        </Key>
      </PageHead>
      {failed ? (
        <>
          <Appearance />
          <div className="mt-4">
            <Problem
              error={failed.error}
              retry={() => {
                for (const read of reads) if (read.isError) void read.refetch();
              }}
            />
          </div>
        </>
      ) : (
        <Grid layout="halves">
          <div className="grid min-w-0 gap-4">
            <Appearance />
            {ready ? <Security account={account.data} /> : <Waiting />}
          </div>
          <div className="grid min-w-0 gap-4">
            {ready ? (
              <>
                <Tokens tokens={tokens.data} />
                <Labels />
                <Sessions sessions={sessions.data} />
                <AccessLog log={events} />
              </>
            ) : (
              <Waiting />
            )}
          </div>
        </Grid>
      )}
    </>
  );
}
