# Design: Outreach — Local-First Job Hunting Desktop App

- **Date:** 2026-12-14
- **Status:** Draft for approval
- **Working title:** Outreach (renameable)

## 1. Intent and Why

The user is a **fresher** (early-career, ~0–2 years) job hunting in India and wants a Windows desktop app that:

- Discovers fresher, internship, and entry-level roles across multiple services and shows them in one place.
- Lets them apply by email: generate a JD-tailored or resume-tailored email and send it from their own Gmail account.
- Checks resume ATS compatibility against a JD.
- Uses the user's own AI API keys (BYOK) — the app carries no AI cost.
- Runs fully locally — no server, no cloud, no telemetry.
- Is open source so others can use and extend it.

Why: the job-hunting loop (find jobs, find a contact email, write a personalized email, send, track follow-ups) is repetitive and scattered across closed SaaS tools. Freshers apply heavily by email in India — postings often say "send your resume to hr@…" — and usually have no network, so a tool that surfaces fresher-friendly postings and drafts a strong first email is disproportionately useful. This app brings the whole loop into one local, hackable tool where the user owns their data, keys, and costs.

## 2. Goals, Non-goals, Anti-goals

### Goals (v1)

- G1 — Discover fresher/internship/entry-level roles from multiple sources: Naukri (fresher filter), Internshala (internships + fresher jobs), Unstop (fresher-friendly opportunities), ATS feeds, Adzuna, Jooble, remote boards.
- G2 — Hard fresher filter: parse each posting's experience requirement and hide roles above the user's threshold (default ≤ 2 years); tag Internship / Fresher / Trainee.
- G3 — Match-first board: jobs ranked by deterministic resume↔JD match score by default, with a minimum-match filter, bookmarks, and hide.
- G4 — Apply-route classification per job (email / external link / walk-in / unknown) from source data and JD text. Email applications are handled fully in-app; other routes show links/info and remain user-handled by design.
- G5 — Find a contact email per job: JD text extraction, company website crawl, optional Hunter.io.
- G6 — Generate email per JD or per resume with BYOK AI; user reviews; send via the user's Gmail; attach resume.
- G7 — Track applications, statuses, and follow-ups (including externally applied jobs marked manually).
- G8 — Deterministic ATS checker (resume vs JD), no AI required, tuned for fresher resumes and **company-level ATS profiles** (detected from the application link, with manual override).
- G9 — AI project suggestions: fresher-scale portfolio projects tailored to a target role (never fabricated company experience).
- G10 — Work offline except for explicit calls to job sources, AI providers, and Gmail.
- G11 — Open source (MIT), Windows installer and portable zip.

### Non-goals (v1)

- Auto-applying without user review.
- Auto-editing or auto-rewriting resume files — fixes and project suggestions are advice only.
- In-app applications on external portals or ATS forms — external routes are surfaced with links and completed by the user outside the app by design.
- Scraping LinkedIn or Indeed.
- IMAP reply inbox sync (planned for a later version).
- Background/tray operation, notifications while the app is closed, and start-with-Windows (planned for v1.1).
- Cloud sync, accounts, mobile, or multi-user.
- Full resume rewriting.
- Multi-language UI.

### Anti-goals

- Sending application emails without explicit user review.
- Storing secrets in plaintext.
- Telemetry or phone-home behavior.
- Requiring a paid service for core features.
- Hard dependence on any single job source.

### UX principles

- Aimed at non-technical freshers: plain language, no jargon, no terminal commands.
- **First-run wizard:** upload/parse resume → optionally connect an AI key → connect Gmail (guided 2FA + App Password steps with a **Test connection** button) → done. Every step is skippable and resumable.
- Guided empty states on every screen ("No jobs yet — add a source").
- Every error is actionable: what happened and what to do next, never a raw stack trace.
- Review-before-send is always visible; destructive actions confirm; success is confirmed with a toast.
- Integrations show clear status (Healthy / Needs attention / Disabled).
- Keyboard shortcuts for common actions (search, compose, send), but everything is reachable with a mouse.

## 3. Constraints

- Windows 10/11 x64.
- India-first product: Indian cities, INR salary display, Indian job boards prioritized; global/remote sources supported but secondary. UI in English.
- Electron + React + TypeScript only. No Python runtime anywhere in the product.
- BYOK: AI keys (OpenAI, Anthropic, Gemini, OpenRouter, Ollama) and optional data API keys (Adzuna, Jooble, Hunter) belong to the user.
- Gmail sending via SMTP + App Password (Google 2FA required). Default daily cap 30 emails; hard ceiling 50.
- Scraping via patchright (patched Playwright for Node), using the system Chrome/Edge channel. No bundled browser fleet.
- SQLite local database; Windows Credential Manager for secrets.
- No backend server. Distribution via GitHub Releases.

## 4. Approaches Considered

### Tech stack

| Option | Verdict | Why |
|---|---|---|
| **A: Electron + React + TypeScript** | **Chosen** | One language; patchright, SQLite, nodemailer, pdf parsing all first-class in Node; large open-source contributor pool; Windows installer via electron-builder; proven by VS Code/Slack/Notion. Cost: larger installer and memory. |
| B: Tauri + React (Rust core) | Rejected | Tiny installer, but patchright/Playwright in Rust still needs a Node sidecar; two runtimes; Rust raises the contributor barrier for an open-source project. |
| C: Python + pywebview/Flask | Rejected | Best scraping/PDF libraries, but weak Windows packaging story, weaker UI, and the user explicitly chose no Python. |

### Scraping engine

| Option | Verdict | Why |
|---|---|---|
| **patchright (Node)** | **Chosen** | Drop-in Playwright replacement; removes Runtime.enable/Console.enable leaks; passes Akamai/Cloudflare/DataDome/Kasada in public benchmarks; runs system Chrome (`channel: "chrome"`) so no browser bundle is shipped; Apache-2.0. |
| Scrapling | Rejected | Excellent but Python-only; would force a Python sidecar and invalidate the single-language stack. |
| Plain Playwright | Rejected | Publicly detectable; fails on Naukri's Akamai bot manager. |

### Email sending

| Option | Verdict | Why |
|---|---|---|
| **SMTP + App Password** | **Chosen** | Simple, fully local, no Google verification of the app; per-user setup (2FA + app password); ~500/day Gmail limit, app caps far lower. |
| Gmail API (OAuth) | Deferred | Cleaner scopes and reply reading, but app verification/privacy policy for distributed open-source apps is a heavy hurdle. May become an optional mode later. |

## 5. Architecture

```
+------------------------------------------------------------------+
| Electron App                                                     |
|                                                                  |
|  Renderer (React + TS + Vite + Tailwind + shadcn/ui)             |
|    Jobs board · Job detail · Email composer · ATS checker ·      |
|    Tracker · Sources · Settings                                  |
|    State: Zustand · Typed IPC bridge                             |
|                                                                  |
|  Main process (Node + TS)                                        |
|    IPC API layer                                                 |
|    SQLite (better-sqlite3) + migrations                          |
|    Secret store (keytar → Windows Credential Manager)            |
|    Source adapters (patchright / HTTP) + scheduler               |
|    Contact finder                                                |
|    AI provider layer (BYOK)                                      |
|    Email service (nodemailer → smtp.gmail.com)                   |
|    ATS engine (deterministic)                                    |
|    Local logger (file-based, no telemetry)                       |
+------------------------------------------------------------------+
```

No backend. All network calls originate from the Electron main process. The renderer is sandboxed with `contextIsolation` on and no `nodeIntegration`.

### Data model (SQLite)

- `profile` — single row: name, email, phone, links, headline, summary.
- `resumes` — id, name, file_path, extracted_text, is_default, created_at.
- `job_sources` — id, type, config_json, enabled.
- `saved_searches` — id, name, source_id, query_json, refresh_minutes, last_run_at.
- `jobs` — id, source_id, external_id, title, company, company_domain (nullable), location, salary_text, experience_text, experience_min_years, experience_max_years, job_type (job/internship/trainee), apply_method (email/external/walk_in/unknown), apply_url (nullable), description, url, posted_at, scraped_at, saved_at (nullable), hidden_at (nullable), dedupe_hash (unique).
- `contacts` — id, job_id, name, email, role, source, confidence.
- `applications` — id, job_id, status, applied_at, follow_up_at, notes.
- `emails` — id, application_id, contact_id, subject, body, attached_resume_id, status (draft/sent/failed), message_id, sent_at, error.
- `email_templates` — id, name, subject, body.
- `ats_reports` — id, resume_id, job_id (nullable), jd_text, ats_profile (generic/greenhouse/lever/ashby/workday/taleo/icims/smartrecruiters/bamboohr), score_json, created_at.
- `project_ideas` — id, job_id (nullable), resume_id (nullable), title, details_json, created_at.
- `settings` — key/value for non-secret settings.
- `ai_calls` — id, provider, model, purpose, tokens_in, tokens_out, created_at (local transparency log).

Secrets live in Windows Credential Manager via keytar, never in SQLite: AI keys per provider, Gmail app password, data-service API keys.

## 6. Job Sources

Adapter interface `JobSource` with `kind: "discover" | "company"` and a normalized `Job` output.

### v1 adapters

- **naukri** — discover; fresher/entry-level search; patchright with system Chrome, session warming, rate limiting, per-source daily cap; opt-in with disclaimer.
- **internshala** — discover; internships and fresher jobs; patchright; opt-in with disclaimer.
- **unstop** — discover; fresher-friendly jobs, internships, and hackathon/competition listings; patchright or public endpoints.
- **adzuna** — discover; HTTP API with user's free key.
- **jooble** — discover; HTTP API with user's free key.
- **remotive**, **remoteok**, **himalayas** — free remote-job APIs.
- **greenhouse**, **lever**, **ashby** — company feeds via free public APIs; user adds company slugs they care about.

LinkedIn and Indeed are intentionally absent. **Freshersworld** is deferred to v1.1: it blocks datacenter IPs and needs residential proxies, which is too heavy for v1. The adapter interface is documented so contributors can add sources.

### Release policy and source risk

Naukri, Internshala, and Unstop are the highest-risk adapters: they sit behind bot detection and can break. They ship **opt-in and labeled Experimental**, each with a health state and auto-disable. **v1 does not block on any scraper.** The minimum shippable source set is Adzuna + Jooble (user keys) + ATS feeds + remote boards (keyless). Scrapers are developed in a timeboxed milestone and never delay the release; if one proves unreliable it stays experimental.

Dedupe: hash of normalized company + title + location; merge contacts/applications onto the canonical job record. Each source enforces its own refresh interval and request rate.

**Save vs. apply:** saving is a bookmark (`saved_at`); hiding is `hidden_at`. A tracker application is created only when the user starts composing/sending an email — saving alone does not enter the pipeline.

### Session and resilience model

- **Naukri / Internshala / Unstop run in an anonymous browser session** — no platform login is required because the apply flow is email-based, not in-platform.
- A **persistent per-user browser profile** (cookies, session warming) lives under app data. No platform credentials are stored.
- Scrapes run **headless by default**. If a bot challenge (Akamai/captcha) appears, the adapter pauses and surfaces a "complete challenge" action that opens a visible browser window; the user solves it and the run resumes. Runs fail cleanly after a bounded wait — never hang forever.
- Each source has a **health state** (healthy / challenged / disabled) surfaced in Sources, and is auto-disabled after repeated failures. The app keeps working with the remaining sources.
- Refresh model (v1): runs only while the app is open, on saved-search intervals, with per-source daily request caps.

### Company domain resolution

Sources rarely provide a company website. The resolver: (1) extract URLs/domains/emails from the JD text; (2) slug-guess `companyname.com` / `.in` / `.co.in` and verify over HTTP; (3) allow a manual domain override per job/company. The result is stored as `jobs.company_domain` and powers contact methods 2 and 3. No extra paid search API in v1.

## 7. Contact Discovery

Three methods, each contact shows its source and confidence:

1. **JD email extraction** — regex over the job description (`hr@`, `careers@`, `recruitment@` patterns). Highest confidence.
2. **Company website crawl** — from the company domain, visit `/`, `/contact`, `/about`, `/careers` with patchright; extract `mailto:` and email regexes; rank hr/careers/recruitment addresses higher.
3. **Hunter.io domain search** — optional, user's free key (50 credits/month).

User can always add or edit a contact manually. Sending is blocked until the user picks or enters a recipient.

### Apply routes

Each job is classified from source data plus JD text into one route:

- **email** — a usable recipient email exists (JD or contact discovery). Fully in-app: generate, review, send, track.
- **external** — posting links to a portal/ATS form. The app shows an "Open application link" button (default browser) and lets the user mark it as applied manually; no form handling, no auto-apply.
- **walk_in / offline** — surface the details and address/instructions; the user handles it.
- **unknown** — the user decides; they can still mark it applied manually.

The route is shown prominently on cards and job detail, so the user always knows what the app can do for that job.

## 8. Email Generation, Sending, Follow-ups

### Generation

- Composer options: basis (JD-match | resume-highlight | hybrid), tone (formal | friendly), length (short | standard), template.
- **Fresher presets:** pitch built from education, projects, internships, certifications, and skills — never fabricated experience; short, respectful, no corporate jargon; optional portfolio/GitHub links.
- Prompt input: trimmed JD, resume text excerpt, profile, job title/company.
- Output: subject + body. User edits freely and can save any draft as a template.

### Sending

- nodemailer → `smtp.gmail.com` (465 SSL or 587 STARTTLS) with the user's Gmail App Password. The app is the SMTP **client**: no mail server runs locally, and no cloud relay is used. Dev/test suites may use Mailpit to capture outgoing mail; production sends only via Gmail.
- From = user's Gmail; attached resume = chosen PDF from the resume library.
- Guardrails: daily send cap (default 30, ceiling 50), duplicate-send prevention per job/contact, mandatory review-before-send, local sent log.

### Follow-ups

- After N days (default 5), the tracker surfaces a follow-up task; follow-up email reuses "Re: …" subject and the same recipient.
- Recording of provider errors with actionable messages.

## 9. ATS Checker (Deterministic, No AI Required)

- Resume parsing: PDF (pdfjs-dist), DOCX (mammoth), TXT/MD.
- JD input: paste text or use a saved job's description.
- Extraction: tokens, stopwords, n-grams, plus a shipped skills dictionary (common tech/role terms); users can add custom keywords.
- Scoring (weights tunable via fixtures): keyword coverage 40%, required sections 15%, contact info 10%, formatting heuristics 15%, action verbs 10%, quantification 10%.
- **Fresher scoring profile:** Education, Projects, Skills, and Certifications are first-class sections; a Work Experience section is not required; internships count as experience. The checks are tuned so a strong fresher resume is not penalized for lacking full-time experience.
- Output: 0–100 score, matched/missing keywords, section checklist, prioritized fixes. Fully offline.
- Optional "AI suggestions" button via BYOK, clearly separated from the deterministic score.

### Company-level ATS profiles

Different ATS products parse resumes differently. The checker detects the company's ATS from the application URL/domain — Greenhouse, Lever, Ashby, Workday, Taleo, iCIMS, SmartRecruiters, BambooHR — and applies that profile's format rules and weights, with manual override and a generic fallback. The report shows which profile was detected and the profile-specific rules that fail. Detection and rules are deterministic, fixture-tested, and run offline.

### Job match score

The jobs board shows a deterministic resume-vs-JD score computed by the same engine and cached in `ats_reports`. It is computed lazily once a default resume exists; changing the default resume invalidates the cache. **Default sort is match score, highest first**, with a minimum-match filter. No per-job AI cost.

## 10. AI Layer (BYOK)

- `AIProvider` interface: `chat(messages, { json?: boolean }) => string`, plus streaming optional.
- Providers: OpenAI, Anthropic, Gemini, OpenRouter, Ollama (local base URL).
- Per provider: key in keychain, model picker with sensible defaults, base URL override.
- **Project suggestions:** given a target job/role and the fresher resume, suggest 1–3 buildable portfolio projects — scope, stack, key features, and resume bullet points. Project-based, never fabricated company experience. Suggestions are saved to `project_ideas`.
- Errors surface clearly; no retry storms; token usage logged locally in `ai_calls`.
- The app remains usable without AI for discovery, ATS checking, tracking, and manual email drafting; AI is required only for generated emails and optional suggestions.

## 11. Security and Privacy

- Secrets in Windows Credential Manager (keytar), never logged.
- Database in `%APPDATA%\<app>\`.
- Zero telemetry; logs are local files.
- Renderer sandbox + typed IPC surface.
- External links open in the default browser.
- In-app disclaimer for scraping legality and cold-email deliverability.

## 12. Open Source and Distribution

- License: MIT.
- GitHub repo with README, CONTRIBUTING (including an "add a job source adapter" guide), issue templates.
- electron-builder → NSIS installer + portable zip; electron-updater with GitHub Releases. Builds are unsigned by default (SmartScreen warning documented); signing can be added later.
- CI: lint, typecheck, unit tests (adapters, ATS scoring, email parsing), Windows build job.

### Installer vs portable data locations

- **Installer build:** DB, logs, and browser profile under `%APPDATA%\<app>\`; auto-update enabled.
- **Portable build:** the same structure inside a `data\` folder next to the executable (USB-friendly); auto-update disabled and documented.
- A single storage-root service resolves paths at startup so no other code hardcodes locations.

## 13. What's Left to the Builder

- Exact UI layout and visual design (follow shadcn/ui defaults; no bespoke design system needed).
- Exact ATS scoring weights and the shipped skills dictionary (fixtures decide).
- Default AI model per provider.
- Final app name and branding.
- Copywriting for disclaimers.
- Whether to add code signing later.

## 14. Indicative Milestones

1. **M1** — Electron skeleton, DB + migrations, settings, secret store, AI provider layer, first-run setup wizard (resume → AI → Gmail with Test connection).
2. **M2** — API source adapters (Adzuna, Jooble, remote boards, ATS feeds) + scheduler.
3. **M3** — Jobs board UI (match-first default sort, bookmarks, hide), job detail, apply-route classification, contact finder.
4. **M4** — Email composer, Gmail send, tracker (incl. manual "applied externally"), follow-ups.
5. **M5** — ATS checker reports UI (engine already shared from M3), company-level ATS profiles, and AI project suggestions.
6. **M6** — Scrapers (Naukri, Internshala, Unstop) — experimental, timeboxed; **release does not depend on this milestone**.
7. **M7** — Packaging, CI, docs, first release.
