# Free deployment: Vercel + Render + Supabase

Written 23 December 2026. Free-tier rules change, so check each provider if a screen looks different. These steps have not been run end to end.

| Part | Runs on | Why |
| --- | --- | --- |
| Web app | Vercel (Hobby) | Static hosting; forwards `/api` to Render so the browser sees one site |
| API | Render (free web service) | Runs Express |
| Database | Supabase (free) | Postgres |
| Daily fetch, digest, reminders | GitHub Actions | Render has no free background worker |
| Email | Brevo, port **2525** | Render free blocks ports 25, 465 and 587 |

## Limits to accept

- Render sleeps after 15 minutes without traffic. The next visit takes about a minute.
- Supabase pauses a free project after a week of inactivity. The scheduled jobs below should prevent that.
- Vercel Hobby is for personal, non-commercial use only.
- GitHub disables schedules in a public repository after 60 days with no repository activity. Re-enable them in the Actions tab. Scheduled runs can also start late.
- Some careers sites may block requests from Render or GitHub addresses even though they work from your laptop.

## 1. Database (Supabase)

1. Create a project at supabase.com. Region: **Singapore**. Use a long password made of letters and numbers only (symbols need URL encoding).
2. Turn the **Data API off** (Project Settings > Data API). iSearch connects to Postgres directly, and this stops the tables being reachable with the public API key.
3. Database Settings > SSL Configuration: download the certificate and save it as `api/certs/supabase-ca.crt`. It is a public certificate and safe to commit.
4. Press **Connect** and copy the **Session pooler** string (port 5432). The "Direct connection" is IPv6 only and will not work from Render. Add the SSL settings to the end:

```
postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres?sslmode=verify-full&sslrootcert=certs/supabase-ca.crt
```

The certificate path is relative to the `api` folder.

## 2. Commit and push

The code this needs is already in the repository:

- `web/vercel.json` forwards `/api` to Render. It contains the placeholder `YOUR-API`, which you replace in step 4.
- `.github/workflows/scheduled.yml` runs the fetch, digest and reminders. Its schedules stay off until step 6.
- `npm run ingest -- reminders` sends due application reminders.

Commit these together with the certificate from step 1 (`api/certs/supabase-ca.crt`), then push. Render and the workflow both need the certificate in the repository. Never commit `.env`.

## 3. Set up the database

Do this from your laptop, in a new terminal, inside `api`:

```bash
export DATABASE_URL='<the string from step 1>'
```

```bash
npx node-pg-migrate up -m migrations
```

Then pick **one**.

**A. Copy your companies and job sources from your local database** (keeps your renames and careers links). Your local database must be fully migrated.

```bash
/opt/homebrew/opt/postgresql@17/bin/pg_dump "postgres://isearch:isearch@localhost:5432/isearch" --data-only -t companies -t company_sources -f ~/isearch-companies.sql
```

```bash
/opt/homebrew/opt/postgresql@17/bin/psql "$DATABASE_URL" --single-transaction -v ON_ERROR_STOP=1 -f ~/isearch-companies.sql
```

**B. Start from the seed list:**

```bash
npm run seed
```

Never run `npm run seed:demo` or `npm test` in this terminal: the demo jobs are fake, and the tests create and delete rows. Close the terminal when you finish.

## 4. API (Render)

New > **Web Service** > connect the GitHub repository.

| Setting | Value |
| --- | --- |
| Root Directory | `api` |
| Region | Singapore |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path | `/api/v1/health` |

Environment variables:

| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `24` |
| `DATABASE_URL` | the string from step 1 |
| `JWT_SECRET` | output of `openssl rand -hex 32` |
| `WEB_ORIGIN` | `https://placeholder.example` for now |
| `SMTP_HOST` | `smtp-relay.brevo.com` |
| `SMTP_PORT` | `2525` |
| `SMTP_USER`, `SMTP_PASS` | from Brevo > SMTP & API |
| `MAIL_FROM` | `iSearch <your verified Brevo sender>` |
| `CRAWLER_USER_AGENT` | `iSearchBot/0.1 (+https://your-site; contact: your contact address)` |
| `TRUST_PROXY` | `2` (check in step 7) |

When it is live, `https://YOUR-API.onrender.com/api/v1/health` (with your service's name) should show `"db":"up"`. Replace `YOUR-API` in `web/vercel.json` with that name, commit and push. Do this before step 5.

## 5. Web app (Vercel)

1. Add New > Project > import the repository.
2. **Root Directory:** `web`. Framework preset: Vite.
3. Deploy, then copy the production address.
4. In Render, set `WEB_ORIGIN` to exactly that address (`https://name.vercel.app`, no trailing slash) and redeploy.

Only that address can log in. Vercel preview addresses will be refused.

## 6. Scheduled jobs (GitHub)

Repository > Settings > Secrets and variables > Actions. Add `DATABASE_URL`, `JWT_SECRET` (same as Render), `WEB_ORIGIN`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `CRAWLER_USER_AGENT`.

Then Actions > scheduled-jobs > **Run workflow** with `run`. When that run succeeds, open the **Variables** tab next to Secrets and add `SCHEDULE_ENABLED` with the value `true`. That turns the schedules on. Your repository is public, so **anyone can read the run logs**. They show source numbers and counts. A failed email logs the mail server's error, which could include a recipient's address. Make the repository private if that matters (private repositories have a monthly minutes limit).

## 7. Finish and check

1. Register on the live site, then make yourself admin from the step 3 terminal (export `DATABASE_URL` again):
   ```bash
   npm run make-admin -- you@example.com
   ```
2. In Admin, press **Fetch now** on one source.
3. Use **Forgot password** to confirm that email arrives.
4. Check `TRUST_PROXY`, which decides whether rate limits see real visitor addresses:
   ```bash
   curl -sD - -o /dev/null https://name.vercel.app/api/v1/health | grep -i ratelimit
   ```
   - Run it from your laptop, then from another network (a phone hotspot). If the second continues the first one's countdown, everyone is sharing a limit: raise the value by 1.
   - Run it with `-H 'X-Forwarded-For: 1.2.3.4'`, changing the number each time. If the count restarts each time, visitors can fake their address: lower the value by 1.

## Updating

Push to `main`: Render and Vercel redeploy by themselves. When a change adds a migration, run step 3's migrate command **before** pushing.

## Backups

The free plan should not be relied on for backups. Now and then, from the step 3 terminal:

```bash
/opt/homebrew/opt/postgresql@17/bin/pg_dump "$DATABASE_URL" -n public -Fc -f ~/isearch-backup.dump
```

## People's data

iSearch stores email addresses, hashed passwords, profile details (name, university, preferences) and each person's tracked applications and notes. Before inviting real users:

- Publish a short privacy notice saying what is kept and who to contact. Mention that the data is held by Supabase and email is sent through Brevo.
- There is **no self-service account deletion** yet. To honour a deletion request, remove the person from the step 3 terminal (export `DATABASE_URL` again, inside `api`). This also removes their profile, notifications and applications:
  ```bash
  /opt/homebrew/opt/postgresql@17/bin/psql "$DATABASE_URL" -c "delete from users where email = 'person@example.com'"
  ```
- Every alert email has an unsubscribe link, and email can be switched off in the profile.
- **Email addresses are not verified.** Until verification is added, anyone can sign up with someone else's address, and that person will receive alerts. Consider adding verification before a public launch.

## Pre-launch checklist

- [ ] The site loads on a deep link such as `/jobs/1` after a refresh
- [ ] Render has `NODE_ENV=production`, a long random `JWT_SECRET`, and `TRUST_PROXY` checked as in step 7
- [ ] `SCHEDULE_ENABLED` is `true` and a scheduled run has succeeded in the Actions tab
- [ ] Brevo sender verified; a real alert email arrived in an inbox (not spam)
- [ ] Demo jobs absent; at least some real sources fetching successfully
- [ ] You are admin; nobody else is (`select email from users where is_admin`)
- [ ] A backup exists and a restore has been tried
- [ ] Privacy notice and a way to request deletion are in place
