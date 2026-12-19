# iSearch: Market Research and Comparison

Date: 2026-12-19. Based on web searches; items marked (unverified) came from self-reported or promotional sources and need a hands-on check before you rely on them.

## 1. Existing platforms

| Platform | Type | Strengths | Gaps relative to iSearch |
|---|---|---|---|
| **LinkedIn Jobs** | Global network | Biggest reach; recruiters check profiles; easy apply | Not Sri Lanka or IT-undergrad specific; noisy; no company-directory view of "all SL IT companies"; its alerts are siloed to LinkedIn |
| **Indeed / Glassdoor** | Global aggregator | Large volume; Glassdoor adds reviews and salaries | Generic; Indeed reportedly limits daily applications (unverified); little SL IT depth |
| **Wellfound** | Startup jobs | Startup and equity focus; simple apply flow | Mostly startups, little Sri Lanka coverage |
| **Handshake** | Campus recruiting | Built for students and new grads | Tied to university partnerships, weak in Sri Lanka |
| **TopJobs.lk** | SL general board | Established local market, broad listings | General, not IT-focused; basic profile matching (unverified) |
| **ikman Jobs** | SL general board | Claims largest SL board, 10,000+ listings (self-claim) | General classifieds style; no tracking or matching |
| **Xpress.jobs** | SL general board | Local employer base | Could not verify features |
| **ITPro.lk** | SL IT-specific board | IT focus; free posting for employers | Employer-posted only; not an aggregator of company career pages (unverified) |
| **Internekak.lk** | SL internship site | Skill, category and location filters; application status tracking; notifications (student-project description, unverified) | Internships only; relies on companies registering |
| **SLASSCOM + BeyondOne internship platform** | National virtual internships | Backed by industry (99x, hSenid, Virtusa, Sysco LABS and others); structured project-based internships | Internships only; no general job matching or tracker |
| **Google for Jobs** | Search aggregator | Pulls from sites that use JobPosting structured data | No profiles, tracker, or SL IT focus |

## 2. Feature comparison

| Feature | iSearch (your plan) | LinkedIn | TopJobs / ikman | ITPro.lk | Internekak |
|---|---|---|---|---|---|
| Sri Lanka IT focus | Yes | No | No | Yes | Partly |
| Undergrad/entry-level focus | Yes | No | No | Partly | Yes |
| Full directory of SL IT companies | Yes (planned) | Partial | No | Partial | No |
| Aggregated jobs from many sources | Yes (scraping) | No | No | No | No |
| Profile-based matching (role, location, work mode) | Yes | Yes | Limited | Limited | Basic |
| Match notifications | Yes | Yes | Basic | Unknown | Yes |
| Application tracker | Yes | Limited | No | No | Yes |
| Link out to original apply page | Yes | N/A | N/A | N/A | N/A |
| Freshness (expired jobs removed) | Planned | Yes | Varies | Varies | Varies |

**Where iSearch is genuinely different:** the combination of (a) an aggregated, deduplicated feed across LinkedIn, local boards and company career pages, (b) a company directory that covers all SL IT firms, (c) matching tuned to undergraduates, and (d) a tracker. I did not find an existing Sri Lankan product that combines all four.

## 3. Risks and gaps in the current concept

1. **Scraping LinkedIn.** The hiQ v. LinkedIn rulings held that scraping public data does not breach the US CFAA, but LinkedIn's terms of service still forbid it, and contract and account-ban risk remains. This is not legal advice. Safer options: link out to LinkedIn searches, use official partner APIs, or skip LinkedIn scraping entirely.
2. **Other sites' terms.** Check robots.txt and terms for TopJobs, ikman, Xpress and company sites. Prefer sources that publish structured data (JobPosting schema), RSS or sitemaps, or ATS public feeds (Greenhouse, Lever, Workable and similar have public job endpoints).
3. **Accuracy and freshness.** Scraped data goes stale. Needed: re-crawl schedules, a `last_seen` timestamp, automatic expiry when a posting disappears, and deduplication across sources.
4. **Employer relationships.** Companies can claim and verify their pages and send feeds directly, which is more reliable than scraping and removes legal friction.
5. **Privacy.** You will store personal data (profiles, applications). Sri Lanka's Personal Data Protection Act applies; plan consent, deletion and data minimisation.
6. **Notification spam.** Match scoring must have a threshold and digest options.
7. **Cold start.** A job portal is only useful with data. Seed the company directory first, then add job sources one at a time.

## 4. Suggested scope

**MVP:** company directory (name, site, careers URL, size, tech stack, location); jobs from sources that allow it; profile (roles, skills, location, work mode, level); rule-based matching; email notifications; application tracker with statuses (saved, applied, interview, offer, rejected) and notes; apply link redirect.

**Later:** skill-weighted scoring, CV upload and parsing, browser extension to capture a job to the tracker, employer self-service, internship and graduate-programme filters, salary data.

## 5. Proposed stack (matches your Postgres + Node requirement)

- Backend: Node.js with TypeScript, Fastify or Express
- Database: PostgreSQL with full-text search (`tsvector`) and `pg_trgm`
- Scraping: Playwright and Cheerio, scheduled with BullMQ on Redis
- Frontend: Next.js with Tailwind
- Auth: email and password plus Google sign-in
- Notifications: email through Resend or SES, plus in-app; web push later
- Hosting: any VPS or container platform

## 6. Sources

- [ITPro.lk vs TopJobs vs LinkedIn](https://itpro.lk/itpro-vs-topjobs-vs-linkedin/)
- [ikmanJOBS](https://ikman.lk/en/ads/sri-lanka/jobs-in-sri-lanka)
- [SLASSCOM and BeyondOne internship platform (Daily Mirror)](https://www.dailymirror.lk/business-news/SLASSCOM-and-BeyondOne-launch-internship-platform-as-a-national-initiative/273-341918)
- [National virtual internship platform (FT.lk)](https://www.ft.lk/business/National-virtual-internship-platform-launches/34-793373)
- [Best job sites in 2026 (hackajob)](https://hackajob.com/talent/job-search-guide/best-job-sites)
- [Google JobPosting structured data](https://developers.google.com/search/docs/data-types/job-posting)
- [hiQ Labs v. LinkedIn (Wikipedia)](https://en.wikipedia.com/wiki/HiQ_Labs_v._LinkedIn)
- [Fenwick on hiQ ruling](https://fenwick.com/insights/publications/hiq-labs-scrapes-by-again-the-ninth-circuit-reaffirms-that-data-scraping-does-not-violate-the-cfaa-1)
