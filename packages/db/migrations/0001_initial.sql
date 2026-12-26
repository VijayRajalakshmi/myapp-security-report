-- Initial schema. Enum-like values mirror packages/shared/src; packages/db/test checks they agree.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  display_name  text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 200),
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'analyst', 'viewer')),
  disabled_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- Only hashes of refresh tokens are stored. family_id lets reuse of an old token revoke the whole chain.
CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id   uuid NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TABLE apks (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          uuid NOT NULL REFERENCES users (id),
  storage_key       uuid NOT NULL UNIQUE,
  original_filename text NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 255),
  size_bytes        bigint NOT NULL CHECK (size_bytes > 0),
  sha256            text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  package_name      text,
  version_name      text,
  version_code      bigint,
  expires_at        timestamptz NOT NULL,
  file_deleted_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, sha256)
);

-- What the user declared about their right to test this APK. It records a claim; it does not prove it.
CREATE TABLE apk_authorizations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apk_id                uuid NOT NULL REFERENCES apks (id),
  declared_by           uuid NOT NULL REFERENCES users (id),
  basis                 text NOT NULL CHECK (basis IN ('owner', 'written_authorization')),
  reference             text,
  statement_version     text NOT NULL,
  dynamic_allowed       boolean NOT NULL DEFAULT false,
  allowed_network_hosts text[] NOT NULL DEFAULT '{}',
  valid_until           timestamptz,
  revoked_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (apk_id, id),
  CHECK (basis = 'owner' OR length(reference) > 0 IS TRUE)
);

CREATE TABLE scans (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apk_id           uuid NOT NULL REFERENCES apks (id),
  authorization_id uuid NOT NULL,
  requested_by     uuid NOT NULL REFERENCES users (id),
  status           text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed', 'cancelled')),
  failure_reason   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  finished_at      timestamptz,
  -- The authorization must be for this APK.
  FOREIGN KEY (apk_id, authorization_id) REFERENCES apk_authorizations (apk_id, id),
  CHECK ((status IN ('completed', 'partial', 'failed', 'cancelled')) = (finished_at IS NOT NULL)),
  CHECK (status <> 'failed' OR failure_reason IS NOT NULL)
);
CREATE INDEX scans_apk_idx ON scans (apk_id);
CREATE INDEX scans_requester_idx ON scans (requested_by, created_at DESC);
CREATE INDEX scans_active_idx ON scans (created_at) WHERE status IN ('queued', 'running');

CREATE TABLE scan_stages (
  scan_id      uuid NOT NULL REFERENCES scans (id) ON DELETE CASCADE,
  stage        text NOT NULL CHECK (stage IN ('intake', 'static', 'dynamic', 'report')),
  status       text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'succeeded', 'failed', 'skipped', 'not_implemented')),
  reason       text,
  tool_versions jsonb NOT NULL DEFAULT '{}',
  limitations  text[] NOT NULL DEFAULT '{}',
  started_at   timestamptz,
  finished_at  timestamptz,
  PRIMARY KEY (scan_id, stage),
  -- A stage that did not run or did not succeed must say why.
  CHECK (status NOT IN ('failed', 'skipped', 'not_implemented') OR reason IS NOT NULL)
);

CREATE TABLE findings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id      uuid NOT NULL,
  stage        text NOT NULL CHECK (stage IN ('static', 'dynamic')),
  category     text NOT NULL CHECK (category IN (
    'permissions', 'exported_component', 'cleartext_traffic', 'insecure_configuration', 'embedded_secret',
    'weak_cryptography', 'vulnerable_dependency', 'runtime_behavior', 'network_behavior')),
  severity     text NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  confidence   text NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  title        text NOT NULL,
  description  text NOT NULL,
  evidence     jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'array' AND evidence <> '[]'::jsonb),
  remediation  text NOT NULL CHECK (length(remediation) > 0),
  limitations  text[] NOT NULL CHECK (cardinality(limitations) > 0),
  source_tool  text NOT NULL,
  source_version text NOT NULL,
  source_rule  text NOT NULL,
  cwe          text CHECK (cwe ~ '^CWE-[0-9]+$'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (scan_id, stage) REFERENCES scan_stages (scan_id, stage) ON DELETE CASCADE
);
CREATE INDEX findings_scan_idx ON findings (scan_id, severity);

CREATE TABLE reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id     uuid NOT NULL REFERENCES scans (id) ON DELETE CASCADE,
  format      text NOT NULL CHECK (format IN ('pdf', 'json')),
  storage_key uuid NOT NULL UNIQUE,
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes  bigint NOT NULL CHECK (size_bytes > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, format)
);

-- Users are disabled rather than deleted, so entries keep pointing at a real account.
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id    uuid REFERENCES users (id),
  action      text NOT NULL,
  target_type text,
  target_id   uuid,
  request_id  text,
  ip_address  inet,
  details     jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_id, occurred_at DESC);
CREATE INDEX audit_logs_target_idx ON audit_logs (target_type, target_id);

CREATE FUNCTION reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END
$$;
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();
