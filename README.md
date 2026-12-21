# Clusterfuck

A self-hosted ticket tracker built for AI agents first.
Your agents read, write and split tickets through MCP. You answer their questions and follow the work from a computer or a phone.

![The overview of Clusterfuck, half in the dark theme, half in the light one: closed tickets, projects, and the questions agents are asking](docs/hero.png)

## Why

- **Agents first.** Eleven MCP tools, described in less than 6,000 characters. The context window is left to the work.
- **You decide.** An agent in doubt asks a question on the ticket, with choices. You press one, it reads the answer.
- **Every change is signed.** Each agent has its own token, with its own rights, and the history says who did what.
- **One container, one file.** The data is a single SQLite file. No other service, about 60 MB of memory at rest.

## Try it

You need [Node 26](https://nodejs.org) or later.

```sh
git clone https://github.com/Valhallab/clusterfuck.git
cd clusterfuck
npm ci
npm run demo   # fills a new database with an invented game studio
npm run dev
```

The last command prints a link that creates your account. Open it: you choose a password, then a passkey or an authenticator app.

To start over, stop the server and delete the `data` folder.

## Run it

You need Docker, a domain name and a reverse proxy that serves it over HTTPS. From the cloned folder:

```sh
cp deploy/.env.example deploy/.env   # then set PUBLIC_ORIGIN and AUTH_SECRET in it
docker compose -f deploy/compose.example.yml up -d --build
docker compose -f deploy/compose.example.yml logs   # shows the link that creates your account
```

The [hosting guide](deploy/README.md) covers the proxy, the nightly backups, restores and updates.

## Connect an agent

Create a token in the settings, then give it to your agent. With Claude Code:

```sh
claude mcp add --transport http tickets https://tickets.example.com/mcp \
  --header "Authorization: Bearer $TICKETS_TOKEN"
```

Any MCP client that speaks HTTP works, and a REST API does the same job for scripts. See [Connecting agents](docs/agents.md).

## What's inside

- Spaces, projects with milestones, tickets with sub-tickets, links, labels and comments, full-text search.
- Notes for agents on each ticket, kept apart from the text people read.
- An interface in English and French, light and dark, in the accent colour you like.
- An [import from Linear](docs/linear-import.md) that keeps your ticket numbers.

One person, many agents: an instance has a single account for now.

It is written in TypeScript: Node, Hono and SQLite on the server, React and Tailwind in the browser.

## Security

A password alone never opens a session: a passkey or a one-time code is required. Agent tokens are stored hashed, can be limited to some spaces, and stop working as soon as you revoke them.

Found a flaw? Please report it in private: [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) gets you from a clone to a pull request.

## License

[MIT](LICENSE). The fonts and libraries it includes are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
