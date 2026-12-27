PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'active', 'paused', 'done', 'archived')),
  planned_minutes INTEGER NOT NULL DEFAULT 0 CHECK (planned_minutes >= 0),
  actual_minutes INTEGER NOT NULL DEFAULT 0 CHECK (actual_minutes >= 0),
  energy TEXT NOT NULL DEFAULT 'medium'
    CHECK (energy IN ('low', 'medium', 'high')),
  starts_at TEXT,
  ends_at TEXT,
  due_at TEXT,
  color TEXT NOT NULL DEFAULT '#5f7561',
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due_at ON tasks(due_at);

CREATE TABLE IF NOT EXISTS study_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  mode TEXT NOT NULL DEFAULT 'pomodoro'
    CHECK (mode IN ('pomodoro', 'stopwatch', 'break')),
  planned_seconds INTEGER,
  break_seconds INTEGER NOT NULL DEFAULT 0,
  energy_before INTEGER CHECK (energy_before BETWEEN 1 AND 5),
  energy_after INTEGER CHECK (energy_after BETWEEN 1 AND 5),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_study_sessions_task_id ON study_sessions(task_id);
CREATE INDEX IF NOT EXISTS idx_study_sessions_started_at ON study_sessions(started_at);

CREATE TABLE IF NOT EXISTS canvas_nodes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'note', 'milestone', 'snapshot', 'review')),
  task_id TEXT,
  week_start TEXT,
  day_index INTEGER CHECK (day_index BETWEEN 0 AND 6),
  title TEXT NOT NULL,
  body TEXT,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT 260,
  height REAL NOT NULL DEFAULT 140,
  color TEXT NOT NULL DEFAULT '#ded8cf',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_canvas_nodes_week_start ON canvas_nodes(week_start);
CREATE INDEX IF NOT EXISTS idx_canvas_nodes_task_id ON canvas_nodes(task_id);

CREATE TABLE IF NOT EXISTS canvas_edges (
  id TEXT PRIMARY KEY,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'dependency'
    CHECK (kind IN ('dependency', 'reference')),
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (source_node_id) REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  FOREIGN KEY (target_node_id) REFERENCES canvas_nodes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_canvas_edges_source ON canvas_edges(source_node_id);
CREATE INDEX IF NOT EXISTS idx_canvas_edges_target ON canvas_edges(target_node_id);

CREATE TABLE IF NOT EXISTS question_snapshots (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  local_path TEXT NOT NULL,
  thumbnail_path TEXT,
  caption TEXT,
  source_device TEXT NOT NULL DEFAULT 'mobile-web',
  review_state TEXT NOT NULL DEFAULT 'inbox'
    CHECK (review_state IN ('inbox', 'scheduled', 'reviewing', 'resolved', 'archived')),
  captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  next_review_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_question_snapshots_task_id ON question_snapshots(task_id);
CREATE INDEX IF NOT EXISTS idx_question_snapshots_review_state ON question_snapshots(review_state);
CREATE INDEX IF NOT EXISTS idx_question_snapshots_next_review_at ON question_snapshots(next_review_at);

CREATE TABLE IF NOT EXISTS spaced_repetition_reviews (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  source_session_id TEXT,
  interval_days INTEGER NOT NULL CHECK (interval_days IN (1, 3, 7, 14, 30)),
  scheduled_for TEXT NOT NULL,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (source_session_id) REFERENCES study_sessions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_spaced_reviews_scheduled_for ON spaced_repetition_reviews(scheduled_for);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  value_type TEXT NOT NULL DEFAULT 'json'
    CHECK (value_type IN ('json', 'string', 'number', 'boolean')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO settings (key, value, value_type) VALUES
  ('timer.default_focus_minutes', '25', 'number'),
  ('timer.default_break_minutes', '5', 'number'),
  ('health.eye_break_enabled', 'true', 'boolean'),
  ('health.water_reminder_minutes', '45', 'number'),
  ('lan.port', '8080', 'number'),
  ('audio.default_ambience', '"rain"', 'json');
