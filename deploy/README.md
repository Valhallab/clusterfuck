# Hosting Clusterfuck

Clusterfuck is one container and one SQLite file. You need:

- a machine with Docker (and the Compose plugin),
- a reverse proxy that serves your domain over HTTPS (Caddy, nginx, Traefik, a hosting platform...),
- an S3-compatible bucket for backups (Cloudflare R2, Backblaze B2, MinIO, AWS S3...).

Examples below use `https://tickets.example.com`.

## 1. Start

```sh
git clone https://github.com/Valhallab/clusterfuck.git
cd clusterfuck
cp deploy/.env.example deploy/.env
```

Edit `deploy/.env`: set `PUBLIC_ORIGIN` to your address and `AUTH_SECRET` to a random value
(`openssl rand -base64 32`). Then:

```sh
docker compose -f deploy/compose.example.yml up -d --build
docker compose -f deploy/compose.example.yml logs
```

The log shows a single-use link, valid 60 minutes, to create the owner account:

```
Create the owner account ... https://tickets.example.com/enroll#...
```

Open it once the proxy is in place (next section). Create the account right away.
You can ask for a new link at any time while no account exists:

```sh
docker compose -f deploy/compose.example.yml exec clusterfuck npm run access -- enroll-link
```

## 2. Settings

Set them in `deploy/.env` (the container reads them at start).

| Variable                      | Default                 | What it does                                                                                    |
| ----------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`               | none, **required**      | Your public address, `https://...`. Used for links, passkeys and the cross-site check.          |
| `AUTH_SECRET`                 | none, **required**      | 32+ characters. Encrypts the 6-digit code secrets. Keep a copy apart from the database.         |
| `CLIENT_IP_HEADER`            | none                    | Header your proxy writes the visitor's address in. See "Proxy".                                 |
| `WEBAUTHN_RP_ID`              | host of `PUBLIC_ORIGIN` | Passkey site name. Change only to share passkeys across sub-domains.                            |
| `DATABASE_PATH`               | `/data/clusterfuck.db`  | Set by the image. Leave it.                                                                     |
| `HOST`, `PORT`                | `0.0.0.0`, `4610`       | Set by the image. The compose file publishes the port on `127.0.0.1` only.                      |
| `BACKUP_S3_ENDPOINT`          | none                    | Storage address, `https://<host>` with no path.                                                 |
| `BACKUP_S3_BUCKET`            | none                    | Bucket name.                                                                                    |
| `BACKUP_S3_ACCESS_KEY_ID`     | none                    | Access key of a key that can read and write that bucket.                                        |
| `BACKUP_S3_SECRET_ACCESS_KEY` | none                    | Its secret.                                                                                     |
| `BACKUP_S3_REGION`            | `auto`                  | Region name; use `auto` for Cloudflare R2, the real region elsewhere (for example `eu-west-1`). |
| `BACKUP_PREFIX`               | empty                   | Folder in the bucket, for example `tickets`.                                                    |

The four required `BACKUP_S3_*` variables are only read by the backup and restore commands.

The server refuses to start in production without a valid `AUTH_SECRET` and an `https://` `PUBLIC_ORIGIN`,
and says which one is wrong.

## 3. Volume

The database lives in the `data` volume mounted on `/data`. It survives updates and restarts.
Everything else in the container is read-only.

Do not copy the `.db` file by hand while the server runs: part of the data is in the `-wal` file.
Use the backup command below.

## 4. Proxy

- **HTTPS only.** Cookies and passkeys need it.
- **Pass the visitor's address.** The server rate-limits sign-in attempts per address. Tell it which header your proxy sets in `CLIENT_IP_HEADER`. The last address of the list is the one used.
- **Make the proxy the only way in.** If visitors could reach port 4610 directly, they could forge that header and dodge the limits. The compose file publishes the port on `127.0.0.1` only. If the proxy runs on another machine, allow only that machine in your firewall. Behind Cloudflare, also accept only Cloudflare's addresses and use `CLIENT_IP_HEADER=cf-connecting-ip`.
- **Leave `Cache-Control` alone.** If your proxy caches files, check that `curl -I https://tickets.example.com/boot.js` still answers `no-cache`: some proxies put their own duration of several hours, and browsers keep an old file after an update. Make it follow the header of the origin for static files only; applied to the whole site, the same setting can put pages and `/healthz` in the cache.

Caddy (sets `X-Forwarded-For` itself):

```
tickets.example.com {
    reverse_proxy 127.0.0.1:4610
}
```

nginx (inside your `server` block with TLS; the header is overwritten, not extended):

```
location / {
    proxy_pass http://127.0.0.1:4610;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Check it: `curl https://tickets.example.com/healthz` answers `{"ok":true,...}`.
Once signed in, open the access log in the settings: it shows your own address, not the one of the proxy,
when `CLIENT_IP_HEADER` is right.

**Health check of a platform.** The image has its own. If your platform runs another one from inside the
container, make it query `http://127.0.0.1:4610/healthz`, not `localhost`: in the image that name can lead to
the IPv6 address, and the server listens on IPv4.

## 5. Backups

One command makes a consistent copy of the live database, checks it, compresses it, uploads it and
checks that the object is in the bucket with the right size. It exits with a non-zero code and a clear
message when anything fails; it never prints a secret.

```sh
docker compose -f deploy/compose.example.yml exec clusterfuck npm run backup
# backup ok: tickets/clusterfuck-2026-12-21T030000Z.db.gz (1553281 bytes) in clusterfuck-backups
```

**Run it every night.** For example from the host's crontab (`crontab -e`), at 03:00:

```
0 3 * * * cd /path/to/clusterfuck && docker compose -f deploy/compose.example.yml exec -T clusterfuck npm run backup >> /var/log/clusterfuck-backup.log 2>&1
```

On a platform with scheduled tasks, run `npm run backup` inside the container instead.
To be told of a failure, wrap it with a monitor that expects the non-zero exit code.

**Keep 30 days.** The script never deletes anything: set a rule on the bucket.

- Cloudflare R2: bucket, Settings, Object lifecycle rules, delete objects 30 days after upload.
- AWS S3 and others: add a lifecycle rule "expire current versions after 30 days".
- MinIO: `mc ilm rule add --expire-days 30 <alias>/<bucket>`.

The backup works in a scratch folder on the volume (it needs free space of about the size of the database)
and holds the compressed copy in memory once, for one upload (at most 5 GB). The container's 256 MB are
plenty for thousands of tickets; raise `mem_limit` if your database grows into hundreds of megabytes.

**Protect the backups.** The container holds the storage keys, so anyone who takes over the application
could also delete the backups. Give the key only the rights it needs (write, no delete), turn on object
versioning or object lock on the bucket if your storage has it, and keep a separate read key for restores
(use it only in the one-off restore command: `docker compose ... run -e BACKUP_S3_ACCESS_KEY_ID=...`).

## 6. Restore

Names are in your bucket (or in the log of the nightly run). Stop the server first, restore, start again:

```sh
docker compose -f deploy/compose.example.yml stop
docker compose -f deploy/compose.example.yml run --rm --no-deps clusterfuck \
  npm run restore -- clusterfuck-2026-12-21T030000Z.db.gz --force
docker compose -f deploy/compose.example.yml up -d
```

- The name can be an object of the bucket (with or without `BACKUP_PREFIX`) or a local `.db.gz` file path.
- Without `--force` it refuses to touch an existing database. With `--force` it checks the backup first
  and only then replaces the database; the old files stay next to it as `clusterfuck.db.before-restore-<time>`
  (delete them when you are sure). Stopping the server first is your job: the command cannot tell an idle server from a stopped one.
- If your platform only runs commands inside the running container, pick a quiet moment, run
  `npm run restore -- <name> --force` there, then restart the container at once. The restored database is the
  one read at the restart; what is written in between is lost.
- Restoring into a new, empty volume (a new machine) needs no `--force`. Use the same `AUTH_SECRET`.
- Practise once before you need it.

## 7. Update

```sh
cd clusterfuck
docker compose -f deploy/compose.example.yml exec clusterfuck npm run backup   # just in case
git pull
docker compose -f deploy/compose.example.yml up -d --build
```

The database is migrated when the new version starts. Rolling back to an older version after a migration
means restoring a backup made before the update.

## 8. Lost access

Reset the access of an account (a new password, a new passkey) with a single-use link valid 60 minutes:

```sh
docker compose -f deploy/compose.example.yml exec clusterfuck npm run access -- reset-link you@example.com
```

Anyone who can run this on the host can do it, so protect the host.

## 9. Keep apart from the database

- `AUTH_SECRET`. Without it the 6-digit codes can no longer be read after a restore (passkeys and
  recovery codes keep working).
- The storage keys of your bucket.
- A note of your restore command.

## Hardening already in the image

Runs as an unprivileged user, read-only file system (only `/data` and `/tmp` are writable), no Linux
capabilities, 256 MB and one processor, health check on `/healthz`, clean stop on `SIGTERM` in a few seconds.
