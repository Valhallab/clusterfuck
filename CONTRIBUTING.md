# Contributing

Thank you for helping. A small fix can go straight to a pull request. For anything larger, open an issue first: we agree on the idea before you spend time on it.

## Set up

You need Node 26 or later, and Chromium or Chrome for the browser tests.

```sh
git clone https://github.com/Valhallab/clusterfuck.git
cd clusterfuck
npm ci
npm run demo   # optional: a database to play with
npm run dev    # prints the address of the interface and a link to create your account
```

The data goes to `data/`, which Git ignores. Delete that folder to start over.

## Check

```sh
npm run check
```

It runs everything a pull request must pass: lint, types, tests, build, then the tests in a browser. It takes about a minute and needs no network. `npm run format` fixes the formatting.

The browser tests look for Chromium in the usual places. If yours is elsewhere, set `CHROMIUM_PATH`. Without a browser they are skipped, and the pull request runs them for you.

## Conventions

- Code, comments, documents and commit messages are in English.
- Every text on screen exists in English and in French (`web/src/i18n/`). Not a French speaker? Write the English one twice and say so in the pull request.
- A rule of the application comes with a test, and so does a fixed bug.
- A new dependency needs a reason in the pull request. We prefer what Node or the browser already does.
- After adding or removing a package used by the interface, run `npm run notices`.
- No secret and no real ticket in the repository: tests and examples use invented data.

[CLAUDE.md](CLAUDE.md) explains how the code is organised and the rules it follows. It is written for people and for coding agents alike.

## Propose a change

1. Fork the repository and create a branch.
2. Keep to one subject, with commits that say what changes and why.
3. Run `npm run check`.
4. Open the pull request, with a screenshot when something changes on screen.

You may use a coding agent. You remain the author: read what it wrote before you send it.

By contributing, you agree that your work is published under the [MIT licence](LICENSE).

## Security

Never open a public issue for a security flaw: see [SECURITY.md](SECURITY.md).
