/** The choices a ticket is made of, for the list's filters, a new ticket and a ticket's sheet. */
import { FolderKanban, Plus, Tag as TagIcon } from "lucide-react";
import type { Priority, TicketState } from "#shared/common.ts";
import type { Label } from "#shared/labels.ts";
import type { ProjectState, ProjectSummary } from "#shared/projects.ts";
import type { Space } from "#shared/spaces.ts";
import { useT } from "@/i18n/index.ts";
import { PRIORITIES, PROJECT_STATES, STATES } from "@/lib/constants.ts";
import type { T } from "@/lib/errors.ts";
import {
  Key,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  PriorityGlyph,
  SelectMenu,
  StateGlyph,
  Tag,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { PROJECT_MARK } from "./parts.tsx";

/** Projects still open to new tickets. */
const RUNNING: readonly ProjectState[] = ["planned", "in_progress"];

export const stateOptions = (t: T) =>
  STATES.map((state) => ({
    value: state,
    label: t(`state.${state}`),
    icon: <StateGlyph state={state} decorative />,
  }));

/** `alone`: no name next to the choice, so "No priority" instead of "None". */
export const priorityOptions = (t: T, alone?: boolean) =>
  PRIORITIES.map((priority) => ({
    value: priority,
    label: t(alone && priority === "none" ? "field.withoutPriority" : `priority.${priority}`),
    icon: <PriorityGlyph priority={priority} decorative />,
  }));

/**
 * "None", then the projects tickets of these spaces can all join: the running ones, and the one
 * they are in.
 */
export const projectOptions = (
  t: T,
  projects: readonly ProjectSummary[],
  current: string | null | undefined,
  spaces: readonly string[],
  alone?: boolean,
) =>
  [
    { value: "", label: t(alone ? "field.withoutProject" : "field.none") },
    ...projects
      .filter(
        (project) =>
          project.key === current ||
          (RUNNING.includes(project.state) &&
            spaces.every((space) => project.spaces.includes(space))),
      )
      .map((project) => ({ value: project.key, label: project.name })),
  ].map((option) => ({ ...option, icon: <FolderKanban aria-hidden /> }));

type Choice<T> = {
  value: T;
  onChange: (value: T) => void;
  /** No name next to the key: "No project" instead of "None". */
  alone?: boolean;
};

/** The space of a new ticket or project; nothing when there is only one. */
export function SpaceMenu({
  value = "",
  onChange,
  spaces,
}: {
  value: string | undefined;
  onChange: (key: string) => void;
  spaces: readonly Space[];
}) {
  const t = useT();
  if (spaces.length < 2) return null;
  return (
    <SelectMenu
      aria-label={t("field.space")}
      size="sm"
      value={value}
      onValueChange={onChange}
      options={spaces.map((space) => ({ value: space.key, label: space.name }))}
    />
  );
}

export function StateMenu({ value, onChange }: Choice<TicketState>) {
  const t = useT();
  return (
    <SelectMenu
      aria-label={t("field.state")}
      size="sm"
      value={value}
      onValueChange={onChange}
      options={stateOptions(t)}
    />
  );
}

export function ProjectStateMenu({ value, onChange }: Choice<ProjectState>) {
  const t = useT();
  return (
    <SelectMenu
      aria-label={t("field.state")}
      size="sm"
      value={value}
      onValueChange={onChange}
      options={PROJECT_STATES.map((state) => ({
        value: state,
        label: t(`project.state.${state}`),
        icon: <StateGlyph state={PROJECT_MARK[state]} decorative />,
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
      options={priorityOptions(t, alone)}
    />
  );
}

export function ProjectMenu({
  value,
  onChange,
  projects,
  space,
  alone,
}: Choice<string | null> & { projects: readonly ProjectSummary[]; space: string }) {
  const t = useT();
  return (
    <SelectMenu
      aria-label={t("field.project")}
      size="sm"
      value={value ?? ""}
      onValueChange={(key) => onChange(key || null)}
      options={projectOptions(t, projects, value, [space], alone)}
    />
  );
}

/** Labels to tick, or a new one; the key shows the chosen ones. */
export function LabelMenu({
  value,
  onChange,
  labels,
  alone,
}: Choice<readonly string[]> & { labels: readonly Label[] }) {
  const t = useT();
  const frame = useFrame();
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
        {labels.length > 0 && <MenuSeparator />}
        <MenuItem
          icon={<Plus aria-hidden />}
          onSelect={() =>
            frame.add({ what: "label", onMade: (name) => onChange([...value, name]) })
          }
        >
          {t("action.newLabel")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Label names with their colours. */
export const withColors = (names: readonly string[], labels: readonly Label[] = []) =>
  names.map((name) => ({ name, color: labels.find((label) => label.name === name)?.color }));
