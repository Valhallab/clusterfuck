/** The choices a ticket is made of, for the list's filters, a new ticket and a ticket's sheet. */
import { FolderKanban, Tag as TagIcon } from "lucide-react";
import type { Priority, TicketState } from "#shared/common.ts";
import type { Label } from "#shared/labels.ts";
import type { ProjectState, ProjectSummary } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { PRIORITIES, STATES } from "@/lib/constants.ts";
import {
  Key,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuTrigger,
  PriorityGlyph,
  SelectMenu,
  StateGlyph,
  Tag,
} from "@/ui/index.ts";

const RUNNING: readonly ProjectState[] = ["planned", "in_progress"];

type Choice<T> = {
  value: T;
  onChange: (value: T) => void;
  /** No name next to the key: "No project" instead of "None". */
  alone?: boolean;
};

export function StateMenu({ value, onChange }: Choice<TicketState>) {
  const t = useT();
  return (
    <SelectMenu
      aria-label={t("field.state")}
      size="sm"
      value={value}
      onValueChange={onChange}
      options={STATES.map((state) => ({
        value: state,
        label: t(`state.${state}`),
        icon: <StateGlyph state={state} decorative />,
      }))}
    />
  );
}

export function PriorityMenu({ value, onChange, alone }: Choice<Priority>) {
  const t = useT();
  return (
    <SelectMenu
      aria-label={t("field.priority")}
      size="sm"
      value={value}
      onValueChange={onChange}
      options={PRIORITIES.map((priority) => ({
        value: priority,
        label: t(alone && priority === "none" ? "field.withoutPriority" : `priority.${priority}`),
        icon: <PriorityGlyph priority={priority} decorative />,
      }))}
    />
  );
}

/** Projects a ticket of this space can join: the running ones, and the one it is in. */
export function ProjectMenu({
  value,
  onChange,
  projects,
  space,
  alone,
}: Choice<string | null> & { projects: readonly ProjectSummary[]; space: string }) {
  const t = useT();
  const offered = projects.filter(
    (project) =>
      project.key === value || (project.spaces.includes(space) && RUNNING.includes(project.state)),
  );
  return (
    <SelectMenu
      aria-label={t("field.project")}
      size="sm"
      value={value ?? ""}
      onValueChange={(key) => onChange(key || null)}
      options={[
        {
          value: "",
          label: t(alone ? "field.withoutProject" : "field.none"),
          icon: <FolderKanban aria-hidden />,
        },
        ...offered.map((project) => ({
          value: project.key,
          label: project.name,
          icon: <FolderKanban aria-hidden />,
        })),
      ]}
    />
  );
}

/** Labels to tick; the key shows the chosen ones. */
export function LabelMenu({
  value,
  onChange,
  labels,
  alone,
}: Choice<readonly string[]> & { labels: readonly Label[] }) {
  const t = useT();
  return (
    <Menu>
      <MenuTrigger>
        <Key size="sm" className="h-auto min-h-7 max-w-full shrink flex-wrap py-1">
          <span className="sr-only">{t("label.before", { label: t("field.labels") })}</span>
          {value.length > 0 ? (
            withColors(value, labels).map((label) => (
              <Tag key={label.name} color={label.color}>
                {label.name}
              </Tag>
            ))
          ) : (
            <>
              <TagIcon aria-hidden />
              {t(alone ? "field.withoutLabel" : "field.noLabel")}
            </>
          )}
        </Key>
      </MenuTrigger>
      <MenuContent>
        {labels.map((label) => (
          <MenuCheckItem
            key={label.name}
            checked={value.includes(label.name)}
            onCheckedChange={(on) =>
              onChange(on ? [...value, label.name] : value.filter((name) => name !== label.name))
            }
          >
            <Tag color={label.color}>{label.name}</Tag>
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/** Label names with their colours. */
export const withColors = (names: readonly string[], labels: readonly Label[] = []) =>
  names.map((name) => ({ name, color: labels.find((label) => label.name === name)?.color }));
