-- Access: human accounts, their second factors, sessions, agent tokens,
-- enrollment links and the access journal. No secret is stored in clear:
-- password = Argon2id PHC string, session/agent/enrollment tokens and recovery codes = SHA-256,
-- TOTP secret = AES-256-GCM (iv | tag | ciphertext) under a key derived from AUTH_SECRET.

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER NOT NULL UNIQUE REFERENCES actors (id),
  email TEXT NOT NULL UNIQUE CHECK (length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  password_hash TEXT NOT NULL,
  password_changed_at INTEGER NOT NULL,
  -- WebAuthn user handle: random, never the row id.
  webauthn_user_id BLOB NOT NULL UNIQUE,
  totp_secret BLOB,
  totp_enabled_at INTEGER,
  -- Last accepted TOTP time step: a code is accepted once.
  totp_last_step INTEGER,
  preferences TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(preferences) AND length(preferences) <= 1000),
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE passkeys (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL CHECK (counter >= 0),
  transports TEXT NOT NULL DEFAULT '[]',
  synced INTEGER NOT NULL CHECK (synced IN (0, 1)),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
) STRICT;
CREATE INDEX passkeys_account ON passkeys (account_id);

CREATE TABLE recovery_codes (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  code_hash BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER,
  UNIQUE (account_id, code_hash)
) STRICT;

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  token_hash BLOB NOT NULL UNIQUE,
  method TEXT NOT NULL CHECK (method IN ('passkey', 'password+totp', 'password+recovery', 'enrollment')),
  created_at INTEGER NOT NULL,
  -- Last full authentication (recent-authentication rule for sensitive actions).
  authenticated_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  -- min(last_seen_at + idle limit, created_at + absolute limit)
  expires_at INTEGER NOT NULL,
  user_agent TEXT,
  ip TEXT
) STRICT;
CREATE INDEX sessions_account ON sessions (account_id);

CREATE TABLE agent_tokens (
  id INTEGER PRIMARY KEY,
  -- Each token is its own agent actor, named after the token.
  actor_id INTEGER NOT NULL UNIQUE REFERENCES actors (id),
  token_hash BLOB NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  can_write INTEGER NOT NULL CHECK (can_write IN (0, 1)),
  -- NULL = every space; otherwise a JSON array of space keys.
  spaces TEXT CHECK (spaces IS NULL OR json_valid(spaces)),
  created_by INTEGER NOT NULL REFERENCES accounts (id),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
) STRICT;

CREATE TABLE enrollment_links (
  id INTEGER PRIMARY KEY,
  token_hash BLOB NOT NULL UNIQUE,
  -- NULL = creates a new account; otherwise resets this account's access.
  account_id INTEGER REFERENCES accounts (id) ON DELETE CASCADE,
  -- NULL = issued by the server itself (start-up or command line): valid only while no account exists
  -- when account_id is NULL. A link issued by an account could add a second one (no route today).
  created_by INTEGER REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
) STRICT;

CREATE TABLE auth_events (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts (id) ON DELETE SET NULL,
  ip TEXT,
  detail TEXT CHECK (detail IS NULL OR length(detail) <= 200)
) STRICT;
