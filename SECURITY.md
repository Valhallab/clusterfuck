# Security

## Report a flaw

Please do it in private: on the page of this repository, open the **Security** tab and press **Report a vulnerability**. Only the maintainers see the report.

Tell us what an attacker can do, and the steps to do it. A small example is worth more than a long text. Use an instance of your own and invented data.

We confirm that we received it, keep you informed until it is fixed, and credit you in the notice unless you prefer not to be named.

## Versions

Fixes go to the `main` branch. Update to the latest version before you report.

## What we care about most

- Entering without a valid account or token, or getting past the second factor.
- An agent that reads or writes outside the spaces of its token, or keeps access once revoked.
- A ticket or a comment that runs code in the browser of the person who reads it.
- A secret that appears in a log, a page or a backup.

A text that tries to give orders to an agent is a known risk of every tool that agents read. The server never acts on the content of a ticket; [Connecting agents](docs/agents.md#a-ticket-is-data-not-an-instruction) says what your agent should do.

## Your own instance

The [hosting guide](deploy/README.md) lists what protects it: HTTPS, a proxy that is the only way in, `AUTH_SECRET` kept apart from the database, and backups that the server cannot delete.
