-- Up Migration
alter table notifications
  add column reasons text[] not null default '{}',
  add column in_app boolean not null default true,
  -- none: no email wanted/needed, pending: waiting to be sent (instant or in the daily digest), sent, failed
  add column email_status text not null default 'none' check (email_status in ('none','pending','sent','failed'));
update notifications set email_status = 'sent' where email_sent_at is not null;
create index notifications_user_created on notifications (user_id, created_at desc);
create index notifications_email_pending on notifications (user_id) where email_status = 'pending';

create table password_resets (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Down Migration
drop table password_resets;
drop index notifications_email_pending, notifications_user_created;
alter table notifications drop column email_status, drop column in_app, drop column reasons;
