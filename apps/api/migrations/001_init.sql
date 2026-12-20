CREATE TABLE parents (
  id text PRIMARY KEY,
  dev_user_id text NOT NULL UNIQUE,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE parent_sessions (
  token_hash text PRIMARY KEY,
  parent_id text NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX parent_sessions_parent_idx ON parent_sessions(parent_id);

CREATE TABLE families (
  id text PRIMARY KEY,
  parent_id text NOT NULL UNIQUE REFERENCES parents(id) ON DELETE CASCADE,
  child_nickname text,
  age_tier text NOT NULL CHECK (age_tier IN ('3-5', '6-8', '9-10')),
  membership_plan text NOT NULL DEFAULT 'free' CHECK (membership_plan IN ('free', 'member')),
  membership_active boolean NOT NULL DEFAULT false,
  membership_expires_at timestamptz,
  membership_updated_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'challenge' CHECK (mode IN ('challenge', 'gentle')),
  stored_rules jsonb NOT NULL,
  epoch integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE devices (
  id text PRIMARY KEY,
  family_id text NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  installation_id text NOT NULL,
  name text NOT NULL,
  model text,
  android_version text,
  app_version text,
  bound_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  unbound_at timestamptz,
  token_hash text UNIQUE,
  applied_epoch integer,
  bypass_revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL
);

CREATE INDEX devices_family_idx ON devices(family_id);
CREATE INDEX devices_token_hash_idx ON devices(token_hash);

CREATE TABLE binding_tickets (
  id text PRIMARY KEY,
  installation_id text NOT NULL,
  device_name text NOT NULL,
  model text,
  android_version text,
  app_version text,
  pair_code text NOT NULL,
  qr_payload text NOT NULL,
  poll_token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  claimed_at timestamptz,
  device_id text REFERENCES devices(id),
  family_id text REFERENCES families(id),
  device_token text,
  invalidated_at timestamptz
);

CREATE INDEX binding_tickets_pair_code_idx ON binding_tickets(pair_code);
CREATE INDEX binding_tickets_poll_hash_idx ON binding_tickets(poll_token_hash);

CREATE TABLE managed_apps_builtin (
  id text PRIMARY KEY,
  package_name text NOT NULL UNIQUE,
  display_name text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE family_managed_apps (
  family_id text NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  package_name text NOT NULL,
  display_name text NOT NULL,
  sort_order integer NOT NULL,
  PRIMARY KEY (family_id, package_name)
);

CREATE TABLE quiz_questions (
  id text PRIMARY KEY,
  tier text NOT NULL CHECK (tier IN ('3-5', '6-8', '9-10')),
  level text NOT NULL CHECK (level IN ('normal', 'easy')),
  prompt text NOT NULL,
  option_style text NOT NULL CHECK (option_style IN ('icons', 'numeric', 'text')),
  options jsonb NOT NULL,
  explain text NOT NULL,
  visual jsonb,
  audio jsonb,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE INDEX quiz_questions_tier_level_idx ON quiz_questions(tier, level);

CREATE TABLE device_daily_ledgers (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  day date NOT NULL,
  watched_seconds integer NOT NULL DEFAULT 0,
  parent_seconds integer NOT NULL DEFAULT 0,
  k integer NOT NULL DEFAULT 0,
  continuous_seconds integer NOT NULL DEFAULT 0,
  wrong_streak integer NOT NULL DEFAULT 0,
  gate_open boolean NOT NULL DEFAULT false,
  gate_suspended boolean NOT NULL DEFAULT false,
  rest_active boolean NOT NULL DEFAULT false,
  rest_ends_at timestamptz,
  locked boolean NOT NULL DEFAULT false,
  lock_reason text CHECK (lock_reason IN ('hardcap', 'bypass')),
  gate_triggers integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0,
  correct_answers integer NOT NULL DEFAULT 0,
  first_try_correct integer NOT NULL DEFAULT 0,
  reward_minutes integer NOT NULL DEFAULT 0,
  reminder_count integer NOT NULL DEFAULT 0,
  lock_events integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (device_id, day)
);

CREATE TABLE device_usage (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  usage_id text NOT NULL,
  day date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('child', 'parent')),
  seconds integer NOT NULL CHECK (seconds >= 0),
  session_id text,
  received_at timestamptz NOT NULL,
  PRIMARY KEY (device_id, usage_id)
);

CREATE INDEX device_usage_device_day_idx ON device_usage(device_id, day);

CREATE TABLE device_events (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  client_event_id text NOT NULL,
  day date NOT NULL,
  type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  data jsonb NOT NULL,
  received_at timestamptz NOT NULL,
  PRIMARY KEY (device_id, client_event_id)
);

CREATE INDEX device_events_device_day_idx ON device_events(device_id, day);

CREATE TABLE quiz_attempts (
  seq bigserial NOT NULL,
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  attempt_id text NOT NULL,
  family_id text NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  day date NOT NULL,
  gate_id text NOT NULL,
  question_id text NOT NULL,
  option_index integer NOT NULL,
  correct boolean NOT NULL,
  wrong_streak_after integer,
  easy_next boolean,
  source text NOT NULL CHECK (source IN ('online', 'event')),
  reward_gain_minutes integer,
  reward_truncated boolean,
  reward_allowed_minutes integer,
  reward_remaining_seconds integer,
  reward_k_after integer,
  request_hash text,
  response_json jsonb,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  PRIMARY KEY (device_id, attempt_id)
);

CREATE INDEX quiz_attempts_device_day_idx ON quiz_attempts(device_id, day);

CREATE TABLE unlocks (
  id text PRIMARY KEY,
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  family_id text NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('active', 'expired', 'ended')),
  minutes integer NOT NULL,
  started_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  ended_at timestamptz,
  ended_early boolean NOT NULL DEFAULT false,
  created_by_parent_id text NOT NULL REFERENCES parents(id),
  extension_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE INDEX unlocks_device_idx ON unlocks(device_id);
CREATE INDEX unlocks_family_idx ON unlocks(family_id);

CREATE TABLE idempotency_keys (
  identity text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  status_code integer,
  response_body jsonb,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (identity, method, path, key)
);
