# iSearch

A job portal for Sri Lankan IT undergraduates. You describe the role, skills, location and work mode you want, and iSearch shows matching openings at Sri Lankan IT companies, alerts you when new ones appear, and helps you track every application.

- **Matched to you:** each job gets a 0 to 100 score against your profile, with plain reasons ("Role: backend developer, Skills: node.js").
- **Company directory:** 268 companies drafted from the public SLASSCOM member list, searchable, each with its current openings.
- **Apply on the company's own site:** iSearch never takes applications. Every job links out.
- **Alerts:** in-app bell plus email, instant or as a daily digest.
- **Application tracker:** a board (Saved, Applied, Interview, Offer, Rejected, Withdrawn) with notes, status history and email reminders.
- **Admin area:** keep companies and job sources healthy.
- **Light and dark mode**, usable on phones.

## How jobs get in (and what it will not do)

Jobs come only from places that allow it:

| Source | How |
|---|---|
| Greenhouse, Lever, Workable | Their documented public job-board APIs. |
| Company careers pages | Only the structured `JobPosting` data many pages publish, and only if the site's `robots.txt` allows it. |

It does **not** scrape LinkedIn or any job board. The crawler is deliberately polite: it obeys `robots.txt` on every page and redirect, waits at least 2 seconds between requests to one host (longer if the site asks), identifies itself, refuses internal network addresses, and caps response size and time. If a site's `robots.txt` is unreachable it assumes "no". A failed run never removes jobs, and a job is only marked closed after it has been missing from two successful runs in a row.

**Be aware:** most Sri Lankan IT companies do not use those ATS products, so right after setup few or no real jobs will appear until you add sources (see [Adding real jobs](#adding-real-jobs)). Until then the site can show fake `[DEMO]` jobs for testing.

## Tech

Node 24, Express 5, TypeScript, PostgreSQL 17, pg-boss (scheduled jobs), React 19, Vite, Tailwind CSS 4. Tests use Vitest and Supertest.

```
api/            Express API, worker, migrations, scripts, tests
  src/routes/     HTTP endpoints (auth, profile, directory, applications, notifications, admin)
  src/ingest/     polite crawler, ATS adapters, job classification, run logic
  src/notify/     matching, email, reminders
  src/scripts/    command-line tools (seed, ingest, make-admin)
  migrations/     SQL migrations
  data/           company seed data
web/            React app
docs/           plan, research, product notes
```

## Run it locally

You need Node 24 and Docker.

```bash
docker compose up -d          # Postgres on 5432, Mailpit (fake inbox) on 1025 and http://localhost:8025
```

```bash
cd api
cp .env.example .env          # then set JWT_SECRET to a long random string
npm install
npm run migrate:up            # create the tables
npm run seed                  # load the 268 companies
npm run seed:demo             # optional: 36 fake [DEMO] jobs so the site is not empty
npm run dev                   # API on http://localhost:4000
```

```bash
cd web
npm install
npm run dev                   # app on http://localhost:5173
```

In a third terminal, if you want scheduled fetching, alerts and reminders to run:

```bash
cd api && npm run worker
```

Sign up at http://localhost:5173. Emails land in Mailpit at http://localhost:8025. Set `SMTP_HOST=log` in `api/.env` to print emails to the API console instead.

### Become an admin

There is no sign-up path to admin by design. Register normally, then:

```bash
cd api && npm run make-admin -- you@example.com
```

An **Admin** link appears in the navigation. Add `--revoke` to take it away.

### Real email with Brevo

Put these in `api/.env` (never commit that file, and never paste the key into chat or an issue):

```
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=<your Brevo SMTP login>
SMTP_PASS=<your Brevo SMTP key>
MAIL_FROM="iSearch <an-address-you-have-verified-in-brevo>"
```

Brevo only sends from senders you have verified, so use a verified address in `MAIL_FROM`.

## Adding real jobs

The company list starts with no job sources. From the **Admin > Companies** page, open a company and either press **Find sources** (reads its careers page, obeys `robots.txt`) or add one by hand, for example a Greenhouse board `https://boards.greenhouse.io/<company>`. Then **Admin > Sources > Fetch now**. The worker repeats this once a day.

The same things are available on the command line from `api/`:

```bash
npm run ingest -- detect --limit 20                        # look for sources on companies that have none
npm run ingest -- add <company-slug> greenhouse <url>      # add one by hand (greenhouse, lever, workable, jsonld, mihcm, rootcode, workday, smartrecruiters, custom)
npm run ingest -- run                                      # fetch everything now, then send alerts
npm run ingest -- status                                   # sources and their last result
npm run ingest -- digest                                   # send the daily digest emails now
```

Before real use, remove the fake jobs: `npm run seed:demo -- --clear`. The admin Overview warns you while any are live.

The company list is a draft. Roughly 30 entries (banks, campuses, call centres) were flagged hidden because they are not IT employers, and every company starts unverified. Review them in **Admin > Companies**.

## Scheduled work

`npm run worker` (one process is enough, and several are safe) runs:

| When | What |
|---|---|
| Daily, 02:00 Sri Lanka time | Fetch all enabled sources, close vanished jobs, match new jobs to people, send instant alerts |
| 08:00 Sri Lanka time | Send daily-digest emails |
| Hourly | Send application reminders that have come due |

## Tests and checks

The tests need a Postgres database and **will create and delete their own rows in it**. Point them at a throwaway database, not one you care about:

```bash
cd api
DATABASE_URL=postgres://isearch:isearch@localhost:5432/isearch_test npm run migrate:up   # once, after creating that database
DATABASE_URL=postgres://isearch:isearch@localhost:5432/isearch_test npm test
npm run typecheck
cd ../web && npm run build
```

## Configuration

All set in `api/.env` (see `api/.env.example`).

| Variable | Meaning | Default |
|---|---|---|
| `DATABASE_URL` | Postgres connection string | required |
| `JWT_SECRET` | Signs login cookies. At least 16 characters; in production at least 32 and random | required |
| `PORT` | API port | 4000 |
| `WEB_ORIGIN` | Address of the web app (CORS, links in emails) | http://localhost:5173 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Mail server. `SMTP_HOST=log` prints emails instead | localhost:1025 |
| `MAIL_FROM` | Sender shown on emails | iSearch <no-reply@isearch.local> |
| `CRAWLER_USER_AGENT` | How the crawler identifies itself. Put a contact address in it | iSearchBot/0.1 |
| `RATE_LIMIT_PER_MIN` | Requests per minute per address | 600 |
| `TRUST_PROXY` | Reverse proxies in front of the API | 0 |
| `NODE_ENV` | `production` turns on secure cookies and startup checks | development |

## Security notes

- Passwords are hashed with argon2. Login is a 7-day `httpOnly`, `SameSite=Lax` cookie, `Secure` in production.
- Changing a password (reset) signs out every other device. Deleted accounts stop working immediately.
- State-changing requests must come from the configured web origin and be JSON (CSRF defence). Inputs are validated and all queries are parameterised.
- Login, sign-up and password reset are rate limited, as is everything else.
- Admin rights are checked in the database on every request.
- Emails escape scraped job text. Reset links last one hour and work once.
- In production the API refuses to start with a weak secret, a non-https `WEB_ORIGIN`, or console-only mail.

## Known limits

- **No email verification.** Anyone can register any address, and alerts go to whatever was typed.
- Few real jobs until sources are added (see above).
- Matching is rule-based keyword scoring, not machine learning. Skill extraction from job text will miss some jobs.
- English only. No CAPTCHA on sign-up.
- Fetching a source from the admin page waits for the crawl to finish.
- Not tested: real Brevo delivery, the tracker's drag-and-drop gesture in every browser, and screen readers beyond basic labelling.
- The web fonts load from Google Fonts. Self-host them if you do not want visitors' browsers contacting Google.

See [docs/deployment.md](docs/deployment.md) to host it for free on Vercel, Render and Supabase.
