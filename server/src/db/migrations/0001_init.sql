-- Clusterfuck core schema. Instants are INTEGER milliseconds since the epoch (UTC);
-- calendar days (due date, project start and target dates) are TEXT 'YYYY-MM-DD'.

CREATE TABLE actors (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'agent', 'system')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at INTEGER NOT NULL,
  disabled_at INTEGER
) STRICT;

CREATE TABLE spaces (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE CHECK (
    length(key) BETWEEN 2 AND 10 AND key GLOB '[A-Z]*' AND key NOT GLOB '*[^A-Z0-9]*'
  ),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- Highest ticket number ever used in the space; the next ticket gets last_number + 1.
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE CHECK (number > 0),
  key TEXT NOT NULL UNIQUE,
  space_id INTEGER NOT NULL REFERENCES spaces (id),
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (state IN ('planned', 'in_progress', 'completed', 'canceled')),
  priority TEXT NOT NULL CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
  start_date TEXT,
  target_date TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  completed_at INTEGER,
  canceled_at INTEGER,
  archived_at INTEGER,
  created_by INTEGER NOT NULL REFERENCES actors (id),
  linear_id TEXT UNIQUE
) STRICT;

-- Spaces a project covers besides its main space.
CREATE TABLE project_spaces (
  project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  space_id INTEGER NOT NULL REFERENCES spaces (id),
  PRIMARY KEY (project_id, space_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE milestones (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  target_date TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  linear_id TEXT UNIQUE,
  UNIQUE (project_id, name)
) STRICT;

CREATE TABLE labels (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL CHECK (color GLOB '#[0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F][0-9A-F]'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE tickets (
  id INTEGER PRIMARY KEY,
  space_id INTEGER NOT NULL REFERENCES spaces (id),
  number INTEGER NOT NULL CHECK (number > 0),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  agent_notes TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (
    state IN ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled', 'duplicate')
  ),
  priority TEXT NOT NULL CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
  project_id INTEGER REFERENCES projects (id),
  milestone_id INTEGER REFERENCES milestones (id),
  parent_id INTEGER REFERENCES tickets (id),
  assignee_id INTEGER REFERENCES actors (id),
  git_branch TEXT,
  due_date TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  completed_at INTEGER,
  canceled_at INTEGER,
  archived_at INTEGER,
  created_by INTEGER NOT NULL REFERENCES actors (id),
  linear_id TEXT UNIQUE,
  UNIQUE (space_id, number),
  CHECK (parent_id IS NULL OR parent_id <> id)
) STRICT;

CREATE INDEX tickets_updated ON tickets (updated_at, id);
CREATE INDEX tickets_created ON tickets (created_at);
CREATE INDEX tickets_completed ON tickets (completed_at) WHERE completed_at IS NOT NULL;
CREATE INDEX tickets_project ON tickets (project_id);
CREATE INDEX tickets_milestone ON tickets (milestone_id) WHERE milestone_id IS NOT NULL;
CREATE INDEX tickets_parent ON tickets (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX tickets_assignee ON tickets (assignee_id) WHERE assignee_id IS NOT NULL;

CREATE TABLE ticket_labels (
  ticket_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  label_id INTEGER NOT NULL REFERENCES labels (id) ON DELETE CASCADE,
  PRIMARY KEY (ticket_id, label_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX ticket_labels_label ON ticket_labels (label_id);

-- blocks: from blocks to. duplicate: from is a duplicate of to.
-- related has no direction and is stored once per pair, with from_id < to_id.
CREATE TABLE ticket_links (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('blocks', 'duplicate', 'related')),
  from_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  created_by INTEGER NOT NULL REFERENCES actors (id),
  UNIQUE (kind, from_id, to_id),
  CHECK (from_id <> to_id),
  CHECK (kind <> 'related' OR from_id < to_id)
) STRICT;

CREATE INDEX ticket_links_to ON ticket_links (to_id);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER REFERENCES tickets (id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects (id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  actor_id INTEGER NOT NULL REFERENCES actors (id),
  actor_label TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  linear_id TEXT UNIQUE,
  CHECK ((ticket_id IS NULL) <> (project_id IS NULL))
) STRICT;

CREATE INDEX comments_ticket ON comments (ticket_id, created_at) WHERE ticket_id IS NOT NULL;
CREATE INDEX comments_project ON comments (project_id, created_at) WHERE project_id IS NOT NULL;

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL CHECK (url GLOB 'https://*'),
  actor_id INTEGER NOT NULL REFERENCES actors (id),
  actor_label TEXT,
  created_at INTEGER NOT NULL,
  linear_id TEXT UNIQUE
) STRICT;

CREATE INDEX attachments_ticket ON attachments (ticket_id);

CREATE TABLE owner_requests (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  -- JSON array of strings, or NULL for a free answer.
  choices TEXT CHECK (choices IS NULL OR json_type(choices) = 'array'),
  state TEXT NOT NULL CHECK (state IN ('open', 'answered', 'withdrawn')),
  asked_by INTEGER NOT NULL REFERENCES actors (id),
  asked_label TEXT,
  asked_at INTEGER NOT NULL,
  answer_choice TEXT,
  answer_text TEXT,
  closed_by INTEGER REFERENCES actors (id),
  closed_at INTEGER,
  import_key TEXT UNIQUE
) STRICT;

CREATE INDEX owner_requests_ticket ON owner_requests (ticket_id);
CREATE INDEX owner_requests_open ON owner_requests (asked_at) WHERE state = 'open';

CREATE TABLE activity (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER REFERENCES tickets (id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects (id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL REFERENCES actors (id),
  actor_label TEXT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  -- Stable key of imported rows (re-running an import never duplicates them).
  import_key TEXT UNIQUE,
  CHECK (ticket_id IS NOT NULL OR project_id IS NOT NULL)
) STRICT;

CREATE INDEX activity_ticket ON activity (ticket_id, at) WHERE ticket_id IS NOT NULL;
CREATE INDEX activity_project ON activity (project_id, at) WHERE project_id IS NOT NULL;
CREATE INDEX activity_at ON activity (at, id);

-- Full-text index of tickets, rowid = tickets.id, kept current by the triggers below.
CREATE VIRTUAL TABLE tickets_fts USING fts5 (
  title, description, agent_notes, comments,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);

CREATE TRIGGER tickets_fts_insert AFTER INSERT ON tickets BEGIN
  INSERT INTO tickets_fts (rowid, title, description, agent_notes, comments)
  VALUES (new.id, new.title, new.description, new.agent_notes, '');
END;

CREATE TRIGGER tickets_fts_update AFTER UPDATE OF title, description, agent_notes ON tickets BEGIN
  UPDATE tickets_fts
  SET title = new.title, description = new.description, agent_notes = new.agent_notes
  WHERE rowid = new.id;
END;

CREATE TRIGGER tickets_fts_delete AFTER DELETE ON tickets BEGIN
  DELETE FROM tickets_fts WHERE rowid = old.id;
END;

CREATE TRIGGER comments_fts_insert AFTER INSERT ON comments WHEN new.ticket_id IS NOT NULL BEGIN
  UPDATE tickets_fts
  SET comments = (SELECT group_concat(body, char(10)) FROM comments WHERE ticket_id = new.ticket_id)
  WHERE rowid = new.ticket_id;
END;

CREATE TRIGGER comments_fts_update AFTER UPDATE OF body ON comments WHEN new.ticket_id IS NOT NULL BEGIN
  UPDATE tickets_fts
  SET comments = (SELECT group_concat(body, char(10)) FROM comments WHERE ticket_id = new.ticket_id)
  WHERE rowid = new.ticket_id;
END;

CREATE TRIGGER comments_fts_delete AFTER DELETE ON comments WHEN old.ticket_id IS NOT NULL BEGIN
  UPDATE tickets_fts
  SET comments = coalesce(
    (SELECT group_concat(body, char(10)) FROM comments WHERE ticket_id = old.ticket_id), ''
  )
  WHERE rowid = old.ticket_id;
END;
