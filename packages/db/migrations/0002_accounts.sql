-- Set when an administrator creates an account or resets its password.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

-- Every account is given a role on purpose: a viewer can read all scans.
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;

CREATE INDEX refresh_tokens_expiry_idx ON refresh_tokens (expires_at);
CREATE INDEX apks_expiry_idx ON apks (expires_at) WHERE file_deleted_at IS NULL;
CREATE INDEX scans_created_idx ON scans (created_at DESC, id DESC);
