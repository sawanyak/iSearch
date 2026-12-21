-- Up Migration
-- One tracked application per person per job. Manually entered ones (job_id is null) are not restricted.
create unique index applications_user_job on applications (user_id, job_id) where job_id is not null;
alter table applications add column reminder_sent_at timestamptz;
create index applications_reminders_due on applications (reminder_at) where reminder_at is not null and reminder_sent_at is null;

-- Down Migration
drop index applications_reminders_due;
drop index applications_user_job;
alter table applications drop column reminder_sent_at;
