-- Up Migration
-- The profile no longer asks for an experience level. What someone wants is captured by their job types.
alter table profiles drop column experience_level;

-- Down Migration
-- The old values cannot be recovered, so everyone comes back as the old default.
alter table profiles add column experience_level text not null default 'intern' check (experience_level in ('intern','graduate','junior'));
