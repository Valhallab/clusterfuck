# Import from Linear

One command brings your Linear tickets into Clusterfuck. They keep their numbers, dates, links and comments: `NV-41` stays `NV-41`.

It reads a folder of JSON files. It opens no network connection and needs no Linear key.

## 1. Prepare the export

Linear has no button that produces these files. Ask an agent connected to Linear to write them, or write a small script against its API. The folder holds:

| File                              | Content                                          |
| --------------------------------- | ------------------------------------------------ |
| `issues-1.json`, `issues-2.json`… | `{ "issues": [ … ] }`, as many files as you like |
| `projects.json`                   | `{ "projects": [ … ] }`                          |
| `labels.json`                     | `{ "labels": [ … ] }`                            |

Include finished and archived tickets if you want their history. The last two lists may be empty.

Here is a ticket. A field marked _optional_ below can be missing or `null`; fields that are not listed are ignored.

```json
{
  "issues": [
    {
      "id": "5f0c1f0e-0001",
      "identifier": "NV-41",
      "title": "Save the game when the window closes",
      "description": "Players lose their last minutes.",
      "status": "In Progress",
      "statusType": "started",
      "priority": "High",
      "team": { "id": "team-nv", "key": "NV", "name": "Nova" },
      "createdAt": "2026-11-01T10:00:00.000Z",
      "updatedAt": "2026-11-03T09:30:00.000Z",
      "labels": [{ "name": "Bug" }],
      "relations": [
        { "relationType": "blocks", "direction": "outbound", "issue": { "identifier": "NV-42" } }
      ],
      "stateHistory": [
        {
          "state": { "id": "state-1", "name": "Backlog", "stateType": "backlog" },
          "startedAt": "2026-11-01T10:00:00.000Z"
        },
        {
          "state": { "id": "state-2", "name": "In Progress", "stateType": "started" },
          "startedAt": "2026-11-03T09:30:00.000Z"
        }
      ],
      "comments": [
        { "id": "comment-1", "body": "Seen on Linux too.", "createdAt": "2026-11-02T08:00:00.000Z" }
      ]
    }
  ]
}
```

- **Optional for a ticket:** `description`, `project` and `projectMilestone` (`{ "id" }`), `parentIssue` (`{ "identifier" }`), `dueDate`, `startedAt`, `completedAt`, `canceledAt`, `archivedAt`, `trashed`, `gitBranchName`, `attachments` (`id`, `createdAt`, `title`, `subtitle`, `url`).
- **`statusType`:** `triage`, `backlog`, `unstarted`, `started`, `completed`, `canceled` or `duplicate`.
- **`priority`:** `No priority`, `Low`, `Medium`, `High` or `Urgent`.
- **`relationType`:** `blocks`, `blockedBy`, `related` or `duplicate`. For a duplicate, `direction` is `inbound` on the ticket that stays.

A project and a label:

```json
{
  "projects": [
    {
      "id": "project-1",
      "identifier": "P-NV-1",
      "name": "First release",
      "statusType": "started",
      "priority": "High",
      "teams": [{ "id": "team-nv", "key": "NV", "name": "Nova" }],
      "createdAt": "2026-10-20T10:00:00.000Z",
      "updatedAt": "2026-11-03T10:00:00.000Z",
      "milestones": [{ "id": "milestone-1", "name": "Playable" }],
      "comments": []
    }
  ]
}
```

```json
{
  "labels": [{ "name": "Bug", "color": "#EB5757" }]
}
```

- **Project `identifier`:** `P-<team key>-<number>`. Choose the numbers and keep them if you import again.
- **Project `statusType`:** `backlog`, `planned`, `started`, `completed` or `canceled`.
- **Optional for a project:** `description` (the summary), `content`, `url`, `leadTeam`, `startDate`, `targetDate`, `startedAt`, `completedAt`, `canceledAt`, `archivedAt`, `trashed`. A milestone takes `description` and `targetDate`.
- **Optional for a label:** `description`, `isGroup`.

## 2. Run it

Try it on a separate file first:

```sh
npm run import:linear -- path/to/export --db data/trial.db
```

| Option                       | Effect                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `--db <file>`                | The database to write. Default: `DATABASE_PATH`, or `data/clusterfuck.db`.         |
| `--report <file>`            | Where to write the report. Default: next to the database.                          |
| `--decision-label <name>`    | The label that means "waits for me". Without it, every label is imported as it is. |
| `--decision-question <text>` | The question asked on those tickets.                                               |

Everything is written in one transaction: if the import fails, no ticket is added. On a database already in use, make a backup before.

The report is a JSON file. Its `ignored` list names every item left out, with the reason. Read it before you say goodbye to Linear.

## What you get

- **Teams** become spaces, and new tickets continue after the highest number.
- **Tickets** keep their number, state, priority, dates, labels, project, milestone, parent, links, branch and state history.
- **Mentions** and addresses of Linear tickets in a text become plain identifiers.
- **Blocks** written as `>>> Agent notes` … `>>>` in a description become the notes for agents.
- **Decisions**, with `--decision-label`: an open ticket with that label gets a question that waits in your inbox. The label itself is not imported.

## What stays behind

- **People.** Assignees are not imported, and every ticket and comment is signed "Linear".
- **Files.** Attachments stay links. An image hosted by Linear stops showing when your Linear account closes.
- **Threads.** Replies under a comment are left out, unless your export lists them as comments.
- **Deleted items**, label groups, cycles, initiatives, estimates and views.

## Run it again

You can import a newer export into the same database: nothing is duplicated, and an unchanged export writes nothing.

Fields that come from Linear are refreshed, so a title changed in Clusterfuck goes back to the one of Linear. What you added in Clusterfuck stays: tickets, comments, labels, answers.
