# Clusterfuck

Ticket tracker by projects: agents first (MCP server and API), human dashboard second.
One TypeScript application, one container, one SQLite file.

This file is for whoever changes the code, a person or their agent: how it is organised, and the rules it follows with their reasons. [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up and propose a change.

## Commands

- `npm ci`, then `npm run check`: lint (Biome), types (`tsc`), tests (`node --test`), build (Vite), browser tests on that build. It is the whole CI and works offline. It must pass before a merge.
- `npm run dev`: the server (`PORT`, default 4610, restarts on change) and Vite (`VITE_PORT`, default `PORT + 1`, the address to open; it proxies `/api`, `/mcp`, `/healthz`).
- `npm run demo`: fills an unused database with an invented studio. It refuses one that holds anything.
- `npm test`: server, script and web tests. One file: `node --test <file>`; under `web/src`, add `--import ./web/test/hooks.ts`.
- `npm run test:browser`: after `npm run build`, with a Chromium of the machine (`CHROMIUM_PATH`), skipped without one.
- `npm run format`: Biome fixes.
- `npm run notices`: rewrites `THIRD_PARTY_NOTICES.md` after a package of the interface changed; a test compares it with the build.
- `npm run hero`: rebuilds the image of the README from the demonstration data, to run when the overview changes.
- `npm start`: the production server; it serves `dist/web`, built by `npm run build`.

Node 26 runs the server's TypeScript as is, with no build: imports end in `.ts`, and only erasable syntax works (no `enum`, no constructor parameter properties). `shared/` is imported as `#shared/<file>.ts` everywhere; the web also has `@/` for `web/src`.

## Environment

`server/src/env.ts` is the only place of the server that reads it: add a variable to its schema. The [hosting guide](deploy/README.md) lists the variables of a production server. `DEV_TOKEN` is for development only, and the server refuses to start in production when it is set.

## Folders

| Folder                                             | Content                                                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `shared/`                                          | zod schemas and types shared by server and web, one file per domain                                         |
| `server/src/db/`                                   | `db.ts` (`node:sqlite` wrapper, transactions, migrations) and `migrations/`                                 |
| `server/src/core/`                                 | the business functions, `(db, actor, input)`: they know nothing of HTTP                                     |
| `server/src/auth/`                                 | accounts, sessions, passkeys, codes, agent tokens; `actor.ts` says who is asking and with which rights      |
| `server/src/http/`                                 | `base.ts` (headers, limits, errors, `/healthz`), `ui.ts` (the built interface), `auth/` and `api/` (routes) |
| `server/src/mcp/`                                  | the MCP server: the same core functions, with answers in compact text                                       |
| `server/src/import/`, `server/src/demo/`           | the import from Linear; the demonstration data                                                              |
| `web/src/ui/`, `web/src/styles/`, `web/src/shell/` | components, themes and accent, the frame around the screens                                                 |
| `web/src/screens/`                                 | one file per screen, their windows and shared parts; `settings/`                                            |
| `web/src/lib/`                                     | API client, queries, session, drafts, Markdown, dates: no component of a screen                             |
| `web/src/i18n/`                                    | every text of the interface, in English and French                                                          |
| `web/src/demo/`                                    | a page that shows every component, to work on them without a server                                         |
| `web/browser/`                                     | browser tests on the production server, and the script of the README image                                  |
| `deploy/`, `Dockerfile`                            | the image, backups, the hosting guide                                                                       |

A request goes: route or MCP tool → `actor` → a function of `core/` → SQLite. HTTP and MCP hold no business rule, so both follow the same rules.

## Plugging a server module

In `server/src/app.ts`: one import and one entry in `modules`. A module is
`{ name, register(app: Hono<AppEnv>, deps: { db, env }), start?(deps) }` and registers routes under its own path;
`start` runs once when the server starts (notices, first writes), never when routes are built. Guard routes with
`requireActor(deps, "read" | "write")` and read `c.get("actor")`. `CoreError` is the only error class, access layer
included: do not catch it, `http/base.ts` gives each code its status and answers `{ error: { code, message } }`.

## Screens

- `web/src/routes.tsx` is the route table; every screen loads on demand. `screens/frame.tsx` is the session guard and the shell around the screens.
- Reads go through the query options of `lib/query.ts`; a ticket changes through `useTicketChange` (shown at once, taken back when refused). Call `refreshLists()` after any other write.
- A failure is shown with `errorText(t, error)`, by its `code`: never the server's English.
- `lib/api.ts` handles `reauth_required` for every request: the confirmation window opens, then the request is sent again. Screens do nothing.
- Text written by agents is untrusted: show it with `<Markdown>` (no raw HTML, bounded cost), turn an address into a link only through `safeHref`.
- No secret in `localStorage`, a query, a draft or the address. No schema library in the application: limits and enums are copied in `lib/constants.ts`, and a test compares them with `shared/`.
- Screens compose `@/ui/index.ts` and write no CSS. Every text is a key of `i18n/en.ts` and `i18n/fr.ts`.

## Business rules that matter

- Every core function validates its input with the `shared/` schema, checks rights, and writes the change, its activity rows and the search index in one transaction (`db.tx`).
- A space outside the actor's scope reads as `not_found` everywhere. A project is seen through any space it covers: only `projectScope` decides, and a ticket or an activity row names a project or a milestone only under it.
- Every write goes through `assertWrite`, which also checks that the credential was not revoked since the request began. Under `/auth`, a change to the account goes through `changeAs` for the same reason.
- `forbidden` is for read-only actors and reserved actions.
- Ticket numbers come from `spaces.last_number + 1` and are never reused.
- SQL is parameterised (positional `?`; lists as JSON through `json_each(?)`); user text reaches FTS5 only through `ftsQuery()`.
- Instants are INTEGER milliseconds UTC in the database, ISO 8601 UTC in outputs; calendar days are `'YYYY-MM-DD'`.

## Migrations

`server/src/db/migrations/NNNN_<topic>.sql`, applied at start in name order, each in a transaction, recorded in `schema_migrations`. Take the number after the highest one. Never edit a merged migration: databases already ran it. Tables are `STRICT`.

## Tests

- `node:test`, next to the code (`*.test.ts`). `server/src/test/helpers.ts` gives `memoryDb()`, `world()` (invented data: two spaces, an owner, agents) and `countQueries()`, which catches a query repeated for each row.
- Temporary files go to `.tmp/`, which Git ignores.
- Only invented data, in tests, examples and screenshots: this repository is public, and a real export or database stays outside it.

## Writing

- Code, comments, documents and commits are in English. French only appears in the `fr.ts` files.
- A comment gives a reason the code cannot show. It does not repeat the code or tell its history.
- No secret in the repository, in a log or in an error message.
- A new dependency must earn its place: the server has five, on purpose.
