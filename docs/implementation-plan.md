# iSearch MVP: Implementation Plan

Status: draft for your review. Nothing has been built yet.

## 1. Decisions made

| Area | Choice |
|---|---|
| Backend | Node.js + Express (TypeScript) |
| Database | PostgreSQL (migrations with `node-pg-migrate`, queries with `pg` + a light query builder, Kysely) |
| Frontend | React + Vite + Tailwind CSS (SPA) |
| Auth | Email + password, bcrypt (argon2), JWT in httpOnly cookie |
| Job sources | ATS public feeds (Greenhouse, Lever, Workable) and company careers pages that allow crawling. **No LinkedIn.** |
| Notifications | In-app + email |
| Job queue / scheduler | `pg-boss` (uses Postgres, so no Redis needed in the MVP) |
| Email | Nodemailer over SMTP (works with Resend, Brevo, Gmail SMTP); Mailpit locally |
| Validation | Zod |
| Testing | Vitest + Supertest |
| Local dev | Docker Compose for Postgres + Mailpit |

## 2. Scope

**In the MVP**
1. Sign up, log in, log out
2. Profile: target roles, skills, preferred locations, work mode (onsite/hybrid/remote), job type (internship/graduate/junior), experience level, notification settings
3. Company directory (search, filters, company page with details and open jobs)
4. Job listing (search, filters, "matches your profile" feed, apply button that opens the original URL)
5. Matching + notifications (in-app and email, instant or daily digest)
6. Application tracker (save a job, mark applied, statuses, notes, dates, reminders)
7. Ingestion pipeline that keeps jobs current and expires dead ones
8. Minimal admin area to manage companies and sources

**Not in the MVP:** CV parsing, employer accounts, Google sign-in, push notifications, scraping of any site without a confirmed permission, salary data.

## 3. Architecture

```
React SPA  ->  Express API  ->  PostgreSQL
                    ^               ^
                    |               |
             pg-boss worker  --------  (same DB)
              - ingest jobs
              - match + notify
              - expire stale jobs
```

One repo, three folders: `web/`, `api/` (includes the worker as a separate entry point), `docs/`.

## 4. Data model

- `users` (id, email, password_hash, email_verified, created_at)
- `profiles` (user_id, full_name, university, graduation_year, work_modes[], job_types[], locations[], notify_channel, digest_frequency)
- `profile_roles` / `profile_skills` (many-to-many with `roles` and `skills` lookup tables)
- `companies` (id, name, slug, website, careers_url, description, size, founded_year, headquarters, industries[], tech_stack[], logo_url, verified, active)
- `company_sources` (id, company_id, type [`greenhouse`|`lever`|`workable`|`jsonld`|`mihcm`|`rootcode`|`workday`|`smartrecruiters`|`custom`|`rss`], url, robots_allowed, last_checked_at, last_status, enabled)
- `jobs` (id, company_id, source_id, external_id, title, normalized_role, description, location, work_mode, job_type, level, skills[], apply_url, posted_at, first_seen_at, last_seen_at, status [`active`|`expired`], content_hash, search_vector)
- `notifications` (id, user_id, job_id, channel, status, created_at, read_at)
- `applications` (id, user_id, job_id nullable, company_name, job_title, apply_url, status [`saved`|`applied`|`interview`|`offer`|`rejected`|`withdrawn`], applied_at, notes, reminder_at)
- `application_events` (status history)
- `ingestion_runs` (source_id, started_at, finished_at, found, new, updated, expired, error)

Indexes: GIN on `jobs.search_vector` and `skills`, unique `(source_id, external_id)`, trigram index on company name.

## 5. Ingestion and freshness

1. **Company seeding.** Build a CSV of Sri Lankan IT companies (name, website, careers URL) from public directories such as SLASSCOM member lists, with each source checked manually. Admin import command loads it. This is the part that needs your help or review.
2. **Source detection.** For each careers URL, a one-off detector looks for a Greenhouse/Lever/Workable board, then JSON-LD `JobPosting`, then an RSS feed. If none is found, the company is listed with a link to its careers page only.
3. **Permission checks.** Before each crawl, fetch and honour `robots.txt`, use a clear User-Agent with a contact URL, rate limit (1 request per few seconds per host), and respect HTTP caching headers. Sources with a disallow are disabled and flagged.
4. **Schedule.** Once a day (02:00 Sri Lanka time).
5. **Normalise.** Map to the `jobs` schema, infer role, level, work mode and skills with keyword rules.
6. **Dedupe.** `(source_id, external_id)` first, then a hash of company + title + location.
7. **Expiry.** A job not seen in 2 consecutive successful runs is marked `expired` and hidden from search; the tracker still shows it as "no longer listed". Also honour `validThrough`.
8. **Monitoring.** `ingestion_runs` plus an admin page showing failing sources.

## 6. Matching and notifications

- Score = weighted sum: role match (40), skills overlap (30), location/work mode (20), job type/level (10). Stored as 0 to 100.
- A notification triggers when score is at least the user's threshold (default 60) for a newly active job.
- A worker step runs after each ingestion: select new jobs, score against profiles, write notifications, then send emails (instant, or batched into a daily digest).
- Unsubscribe link and per-user channel controls.

## 7. API (REST, `/api/v1`)

- Auth: `POST /auth/register`, `/auth/login`, `/auth/logout`, `GET /auth/me`, password reset
- Profile: `GET/PUT /profile`
- Companies: `GET /companies`, `GET /companies/:slug`
- Jobs: `GET /jobs` (query, filters, pagination), `GET /jobs/:id`, `GET /jobs/recommended`
- Notifications: `GET /notifications`, `POST /notifications/:id/read`
- Applications: `GET/POST /applications`, `PATCH/DELETE /applications/:id`
- Admin: companies and sources CRUD, trigger ingestion, view runs

Security: Helmet, CORS allow-list, rate limiting on auth, CSRF protection for cookie auth, parameterised queries, input validation.

## 8. Frontend pages

Landing, Register/Login, Onboarding (profile wizard), Dashboard (matches + stats), Jobs (search/filters), Job detail, Companies, Company detail, Notifications, Tracker (kanban board and list view), Profile/Settings, Admin.

Design: clean modern look, Inter font, indigo/slate palette, card layout, light and dark mode, responsive.

## 9. Milestones

| # | Milestone | Outcome |
|---|---|---|
| 1 | Project setup | Monorepo, Docker Compose, TypeScript, lint, CI script, migrations |
| 2 | Auth + profile | Register/login, onboarding wizard |
| 3 | Companies + jobs read APIs and UI | Directory, search, filters, with seed data |
| 4 | Ingestion pipeline | Greenhouse/Lever/Workable/JSON-LD adapters, robots check, expiry |
| 5 | Matching + notifications | Scoring, in-app bell, email and digest |
| 6 | Application tracker | Kanban, status history, reminders |
| 7 | Admin + hardening | Source monitoring, tests, security pass |
| 8 | Polish + deployment guide | UI polish, README, deploy notes |

## 10. Answers to open questions (confirmed)

1. Company list: I draft it from public sources; you verify.
2. Matching: rule-based scoring for the MVP.
3. Deployment: local only for now.
4. Language: English only.
5. Email: Brevo free SMTP account (credentials go in `api/.env`, never committed). Mailpit is used in dev until you add them.

## 11. Risks

- Few Sri Lankan IT companies use Greenhouse/Lever/Workable; many have custom pages. Expect many companies to be listed with an external careers link only at first. Custom-page adapters can be added one company at a time where robots.txt allows.
- JSON-LD on careers pages is inconsistent, so the quality varies by source.
- Keyword-based skill extraction will miss some jobs; plan to tune it.
