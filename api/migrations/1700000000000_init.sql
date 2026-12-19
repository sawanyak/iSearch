-- Up Migration
create extension if not exists pg_trgm;
create extension if not exists citext;

create table users (
  id bigserial primary key,
  email citext not null unique,
  password_hash text not null,
  email_verified boolean not null default false,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table profiles (
  user_id bigint primary key references users(id) on delete cascade,
  full_name text,
  university text,
  graduation_year int,
  experience_level text not null default 'intern' check (experience_level in ('intern','graduate','junior')),
  roles text[] not null default '{}',
  skills text[] not null default '{}',
  locations text[] not null default '{}',
  work_modes text[] not null default '{}',
  job_types text[] not null default '{}',
  notify_in_app boolean not null default true,
  notify_email boolean not null default true,
  digest_frequency text not null default 'instant' check (digest_frequency in ('instant','daily')),
  match_threshold int not null default 60 check (match_threshold between 0 and 100),
  updated_at timestamptz not null default now()
);

create table companies (
  id bigserial primary key,
  name text not null,
  slug text not null unique,
  website text,
  careers_url text,
  description text,
  size text,
  founded_year int,
  headquarters text,
  industries text[] not null default '{}',
  tech_stack text[] not null default '{}',
  logo_url text,
  verified boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index companies_name_trgm on companies using gin (name gin_trgm_ops);

create table company_sources (
  id bigserial primary key,
  company_id bigint not null references companies(id) on delete cascade,
  type text not null check (type in ('greenhouse','lever','workable','jsonld','rss')),
  url text not null,
  robots_allowed boolean,
  enabled boolean not null default true,
  last_checked_at timestamptz,
  last_status text,
  unique (company_id, type, url)
);

create table jobs (
  id bigserial primary key,
  company_id bigint not null references companies(id) on delete cascade,
  source_id bigint references company_sources(id) on delete set null,
  external_id text not null,
  title text not null,
  normalized_role text,
  description text,
  location text,
  work_mode text check (work_mode in ('onsite','hybrid','remote')),
  job_type text check (job_type in ('internship','graduate','junior','other')),
  level text,
  skills text[] not null default '{}',
  apply_url text not null,
  posted_at timestamptz,
  valid_through timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  missed_runs int not null default 0,
  status text not null default 'active' check (status in ('active','expired')),
  content_hash text,
  search_vector tsvector generated always as (
    to_tsvector('english', coalesce(title,'') || ' ' || coalesce(description,'') || ' ' || coalesce(location,''))
  ) stored,
  unique (source_id, external_id)
);
create index jobs_search on jobs using gin (search_vector);
create index jobs_skills on jobs using gin (skills);
create index jobs_status_company on jobs (status, company_id);

create table notifications (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  job_id bigint not null references jobs(id) on delete cascade,
  score int not null,
  email_sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, job_id)
);

create table applications (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  job_id bigint references jobs(id) on delete set null,
  company_name text not null,
  job_title text not null,
  apply_url text,
  status text not null default 'saved' check (status in ('saved','applied','interview','offer','rejected','withdrawn')),
  applied_at date,
  notes text,
  reminder_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index applications_user on applications (user_id, status);

create table application_events (
  id bigserial primary key,
  application_id bigint not null references applications(id) on delete cascade,
  status text not null,
  created_at timestamptz not null default now()
);

create table ingestion_runs (
  id bigserial primary key,
  source_id bigint not null references company_sources(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  found int default 0,
  new_jobs int default 0,
  updated int default 0,
  expired int default 0,
  error text
);

-- Down Migration
drop table ingestion_runs, application_events, applications, notifications, jobs, company_sources, companies, profiles, users;
