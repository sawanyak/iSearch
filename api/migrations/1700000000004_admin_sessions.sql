-- Up Migration
-- Tokens issued before this moment stop working. Null means the password was never changed, so every token is fine.
alter table users add column password_changed_at timestamptz;
create index ingestion_runs_source on ingestion_runs (source_id, started_at desc);

-- Down Migration
drop index ingestion_runs_source;
alter table users drop column password_changed_at;
