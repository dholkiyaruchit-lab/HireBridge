CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  links TEXT NOT NULL DEFAULT '',
  headline TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT ''
);

CREATE TABLE resumes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  extracted_text TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX resumes_single_default ON resumes (is_default) WHERE is_default = 1;

CREATE TABLE job_sources (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('discover', 'company')),
  config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 0,
  health TEXT NOT NULL DEFAULT 'healthy' CHECK (health IN ('healthy', 'challenged', 'disabled')),
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT
);

CREATE TABLE saved_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES job_sources (id) ON DELETE CASCADE,
  query_json TEXT NOT NULL,
  refresh_minutes INTEGER NOT NULL DEFAULT 60,
  last_run_at TEXT
);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  external_id TEXT,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  company_domain TEXT,
  location TEXT,
  salary_text TEXT,
  experience_text TEXT,
  experience_min_years REAL,
  experience_max_years REAL,
  job_type TEXT NOT NULL DEFAULT 'job' CHECK (job_type IN ('job', 'internship', 'trainee')),
  apply_method TEXT NOT NULL DEFAULT 'unknown' CHECK (apply_method IN ('email', 'external', 'walk_in', 'unknown')),
  apply_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  posted_at TEXT,
  scraped_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  saved_at TEXT,
  hidden_at TEXT,
  dedupe_hash TEXT NOT NULL UNIQUE
);

CREATE INDEX jobs_company_idx ON jobs (company);
CREATE INDEX jobs_posted_at_idx ON jobs (posted_at);

CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  name TEXT,
  email TEXT NOT NULL,
  role TEXT,
  source TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (job_id, email)
);

CREATE INDEX contacts_job_id_idx ON contacts (job_id);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'replied', 'interview', 'offer', 'rejected', 'withdrawn')),
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  follow_up_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (job_id)
);

CREATE TABLE emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs (id) ON DELETE SET NULL,
  application_id INTEGER REFERENCES applications (id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts (id) ON DELETE SET NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  attached_resume_id INTEGER REFERENCES resumes (id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'failed')),
  message_id TEXT,
  sent_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX emails_sent_at_idx ON emails (sent_at);

CREATE TABLE email_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL
);

CREATE TABLE ats_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resume_id INTEGER NOT NULL REFERENCES resumes (id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs (id) ON DELETE CASCADE,
  jd_text TEXT NOT NULL,
  ats_profile TEXT NOT NULL DEFAULT 'generic' CHECK (ats_profile IN ('generic', 'greenhouse', 'lever', 'ashby', 'workday', 'taleo', 'icims', 'smartrecruiters', 'bamboohr')),
  score_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX ats_reports_job_resume_idx ON ats_reports (job_id, resume_id);

CREATE TABLE project_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs (id) ON DELETE CASCADE,
  resume_id INTEGER REFERENCES resumes (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE ai_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
