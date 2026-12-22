import { useState } from "react";
import { useT } from "@/i18n/index.ts";
import { ActionKey, Dialog, Key } from "@/ui/index.ts";
import { FormProblem, useProblems } from "./form.tsx";

type Removal = {
  title: string;
  text: string;
  /** What the key does: "Remove", "Revoke", "Archive". */
  action: string;
  run: () => Promise<unknown>;
};

/** Asks before something heavy to take back; a refusal is explained in the window. */
function ConfirmRemoval({ removal, onClose }: { removal: Removal; onClose: () => void }) {
  const t = useT();
  const { problems, run } = useProblems();
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={removal.title}
      description={removal.text}
      footer={
        <>
          <Key onClick={onClose} data-initial-focus>
            {t("action.cancel")}
          </Key>
          <ActionKey
            icon={null}
            onAction={async () => {
              await run(removal.run);
              onClose();
            }}
          >
            {removal.action}
          </ActionKey>
        </>
      }
    >
      <FormProblem>{problems.form}</FormProblem>
    </Dialog>
  );
}

/** The removal waiting for its confirmation, and the window that asks. */
export function useRemoval() {
  const [removal, ask] = useState<Removal | null>(null);
  return {
    ask,
    window: removal && <ConfirmRemoval removal={removal} onClose={() => ask(null)} />,
  };
}
