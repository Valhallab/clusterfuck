// Rewriting of Linear Markdown: mentions, Linear addresses, agent-notes blocks.

/** What the rewriter needs to resolve mentions. */
export type MentionMaps = {
  /** Linear project id -> Clusterfuck project key. */
  projectById: Map<string, string>;
  /** Linear project address (without query or hash) -> project key. */
  projectByUrl: Map<string, string>;
};

const ATTR = (name: string) => new RegExp(`\\b${name}="([^"]*)"`);
const ISSUE_TAG = /<issue\b[^>]*\/>/g;
const PROJECT_TAG = /<project\b[^>]*\/>/g;
const LINEAR_ISSUE_URL =
  /^https:\/\/linear\.app\/[^/\s]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)(?:[/?#][^\s]*)?$/;
const LINEAR_PROJECT_URL = /^(https:\/\/linear\.app\/[^/\s]+\/project\/[^/?#\s]+)/;
const MD_LINK = /\[([^\]\n]*)\]\(<([^>\s]+)>\)|\[([^\]\n]*)\]\((https:\/\/linear\.app\/[^)\s]+)\)/g;
const BARE_LINEAR = /https:\/\/linear\.app\/[^\s)>\]]*[^\s)>\].,;:!?'"]/g;

/** Clusterfuck identifier for a Linear address, or null when it is not a ticket or known project. */
function linearTarget(url: string, maps: MentionMaps): string | null {
  const issue = url.match(LINEAR_ISSUE_URL);
  if (issue?.[1]) return issue[1].toUpperCase();
  const project = url.match(LINEAR_PROJECT_URL);
  return project?.[1] ? (maps.projectByUrl.get(project[1]) ?? null) : null;
}

/**
 * `<issue label="NV-41" …/>` -> `NV-41`; `<project id=…/>` -> its key;
 * `[NV-38](<https://linear.app/…/issue/NV-38/…>)` -> `NV-38` (other text: `text (NV-38)`);
 * `[text](<address>)` -> `[text](address)`; bare Linear ticket or project addresses -> identifier.
 * Placeholders such as `<appid>` are left alone: only self-closing issue and project tags match.
 */
export function rewriteText(text: string, maps: MentionMaps): string {
  return text
    .replace(ISSUE_TAG, (tag) => tag.match(ATTR("label"))?.[1] ?? tag)
    .replace(PROJECT_TAG, (tag) => {
      const id = tag.match(ATTR("id"))?.[1];
      return (id && maps.projectById.get(id)) || tag.match(ATTR("label"))?.[1] || tag;
    })
    .replace(MD_LINK, (whole, angleText, angleUrl, plainText, plainUrl) => {
      const label: string = angleText ?? plainText;
      const url: string = angleUrl ?? plainUrl;
      const target = linearTarget(url, maps);
      if (target) return label.trim() === target ? target : `${label} (${target})`;
      return angleUrl ? `[${label}](${url})` : whole;
    })
    .replace(BARE_LINEAR, (url) => linearTarget(url, maps) ?? url);
}

export const countLinearUrls = (text: string): number => text.match(/linear\.app/g)?.length ?? 0;

export type NotesSplit = {
  description: string;
  agentNotes: string;
  /** none: no block; split: cut cleanly; unsplit: malformed, everything kept in the description. */
  status: "none" | "split" | "unsplit";
  /** Titles of blocks other than "Agent notes", appended to the notes under a heading. */
  extraBlocks: string[];
  /** Text found after a block, kept in the description. */
  textAfter: boolean;
};

const BLOCK_START = /^>>>[ \t]+(\S.*?)[ \t]*$/;
const BLOCK_END = /^>>>[ \t]*$/;

/**
 * Moves `>>> Title` … `>>>` blocks (at line start) into the agent notes. The "Agent notes"
 * block gives its content as is; any other block keeps its title as a `###` heading.
 * Text outside blocks stays in the description. An unclosed, nested or stray block marker
 * leaves the whole text in the description.
 */
export function splitAgentNotes(text: string): NotesSplit {
  const lines = text.split("\n");
  if (!lines.some((l) => BLOCK_START.test(l) || BLOCK_END.test(l)))
    return { description: text, agentNotes: "", status: "none", extraBlocks: [], textAfter: false };

  const outside: string[][] = [[]];
  const blocks: { title: string; lines: string[] }[] = [];
  let open: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const start = line.match(BLOCK_START);
    if (start?.[1]) {
      if (open) return unsplit(text);
      open = { title: start[1], lines: [] };
    } else if (BLOCK_END.test(line)) {
      if (!open) return unsplit(text);
      blocks.push(open);
      open = null;
      outside.push([]);
    } else if (open) open.lines.push(line);
    else (outside.at(-1) as string[]).push(line);
  }
  if (open) return unsplit(text);

  const notes = blocks.map((b) => {
    const body = b.lines.join("\n").trim();
    return /^agent notes$/i.test(b.title) ? body : `### ${b.title}\n\n${body}`;
  });
  const segments = outside.map((s) => s.join("\n").trim());
  return {
    description: segments.filter((s) => s !== "").join("\n\n"),
    agentNotes: notes.filter((n) => n !== "").join("\n\n"),
    status: "split",
    extraBlocks: blocks.filter((b) => !/^agent notes$/i.test(b.title)).map((b) => b.title),
    textAfter: segments.slice(1).some((s) => s !== ""),
  };
}

function unsplit(text: string): NotesSplit {
  return {
    description: text,
    agentNotes: "",
    status: "unsplit",
    extraBlocks: [],
    textAfter: false,
  };
}
