# Outreach App — Implementation Plan (v1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local-first, open-source Windows desktop app for freshers that discovers fresher/internship jobs, ranks them by resume match, finds HR/careers emails, generates and sends tailored application emails via the user's Gmail, checks company-level ATS compatibility, and tracks applications.

**Architecture:** Electron app — a React renderer talks over a typed, zod-validated IPC bridge to a Node main process that owns SQLite (better-sqlite3), secrets (keytar), AI providers (BYOK), job-source adapters (HTTP + patchright), the deterministic ATS engine, and SMTP sending (nodemailer). No backend, no telemetry.

**Tech Stack:** Electron + electron-vite, React + TypeScript, Tailwind + shadcn/ui, Zustand, better-sqlite3, keytar, zod, patchright, nodemailer, pdfjs-dist, mammoth, vitest, electron-builder.

**Spec:** `docs/superpowers/specs/2026-12-14-outreach-app-design.md`

## Global Constraints

- Windows 10/11 x64; India-first product; UI in English.
- Electron + React + TypeScript only. No Python runtime anywhere in the product.
- BYOK AI: OpenAI, Anthropic, Gemini, OpenRouter, Ollama. Optional data keys: Adzuna, Jooble, Hunter.
- Gmail SMTP + App Password (2FA required). Default daily cap 30 emails; hard ceiling 50.
- Scraping via patchright using system Chrome/Edge; no bundled browser fleet.
- SQLite database; secrets only in Windows Credential Manager (keytar), never SQLite or logs.
- No backend server; zero telemetry.
- Scrapers are opt-in, labeled Experimental, and never block release.
- License: MIT.

## Review Focus

1. **Portable build** — packaged data (DB, logs, browser profile) must live in `data\` next to the executable, never `%APPDATA%`; auto-update must be off. Test in Task 2.
2. **Gmail App Password pasted with spaces** — Google displays passwords as 4 groups of 4; the app must strip spaces before authenticating. Test in Task 9.
3. **Scanned/image-only PDF resumes** — extraction yields empty text; the wizard must surface an actionable error instead of silently continuing. Test in Task 8.
4. **Experience strings** — `Fresher`, `0-2 years`, `0 – 1 Yrs`, `2+ years`, missing; the filter must not hide legitimate fresher jobs or show 5-year roles. Test in Task 15.
5. **No default resume** — match score must be `null` (not 0) and board/sort must still work. Test in Tasks 18–19.

## File Structure

```
outreach-app/
├── package.json, electron.vite.config.ts, electron-builder.yml
├── tsconfig.json, tsconfig.node.json, tsconfig.web.json
├── tailwind.config.ts, postcss.config.js, components.json
├── vitest.config.ts
├── docs/superpowers/{specs,plans}/
├── resources/skills-dictionary.json
├── src/
│   ├── shared/
│   │   ├── types.ts          # Job, Contact, AtsReport, EmailDraft, etc.
│   │   ├── ipc.ts            # channel names + zod payload schemas
│   │   └── constants.ts
│   ├── main/
│   │   ├── index.ts          # app bootstrap, window, single instance
│   │   ├── logging/logger.ts
│   │   ├── storage/paths.ts
│   │   ├── db/{database.ts,migrations/001_init.sql,repositories/*.ts}
│   │   ├── secrets/secretStore.ts
│   │   ├── ipc/{router.ts,handlers/*.ts}
│   │   ├── ai/{types.ts,providers/*.ts,registry.ts}
│   │   ├── resumes/parse.ts
│   │   ├── mailer/{mailer.ts,smtp.ts}
│   │   ├── sources/{types.ts,registry.ts,http.ts,browser.ts,adapters/*.ts}
│   │   ├── scheduler/scheduler.ts
│   │   ├── matching/{experience.ts,applyRoute.ts,keywords.ts}
│   │   ├── ats/{profiles.ts,engine.ts}
│   │   ├── contacts/{emails.ts,domain.ts,crawl.ts,hunter.ts}
│   │   ├── emails/generator.ts
│   │   └── projects/suggest.ts
│   ├── preload/index.ts
│   └── renderer/
│       ├── index.html, main.tsx, App.tsx
│       ├── lib/ipc.ts
│       ├── stores/*.ts
│       ├── components/ui/*.tsx, components/{JobCard,AtsScore,StatusBadge}.tsx
│       └── pages/{Onboarding,Jobs,JobDetail,Ats,Tracker,Sources,Settings}.tsx
└── tests/
    ├── main/**.test.ts
    └── fixtures/{html,json,resumes}/
```

---

## Task 1: Project scaffold, app shell, logging

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig*.json`, `tailwind.config.ts`, `postcss.config.js`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/shared/constants.ts`, `src/main/logging/logger.ts`, `vitest.config.ts`
- Test: `tests/main/scaffold.test.ts`

**Interfaces:**
- Produces: `APP_NAME = "Outreach"`, `APP_ID = "com.outreach.app"` from `src/shared/constants.ts`; `logger.info/warn/error(msg: string, meta?: object)` writing to a file in the resolved storage root and console.

- [ ] **Step 1: Init repo and scaffold** — `git init`; `npm create @quick-start/electron` equivalent manual setup with electron-vite React-TS template; install Tailwind, shadcn/ui deps; add `npm test` → `vitest run`, `typecheck` → `tsc --noEmit`.
- [ ] **Step 2: Write failing test**
```ts
// tests/main/scaffold.test.ts
import { APP_NAME, APP_ID } from '../../src/shared/constants';
test('app identity', () => { expect(APP_NAME).toBe('Outreach'); expect(APP_ID).toBe('com.outreach.app'); });
```
- [ ] **Step 3: Run** `npx vitest run tests/main/scaffold.test.ts` → FAIL (module missing).
- [ ] **Step 4: Implement constants, minimal main window (contextIsolation on, sandbox on), preload stub, renderer shell, logger.**
- [ ] **Step 5: Run** tests pass; `npm run typecheck`; `npm run build` succeeds.
- [ ] **Step 6: Commit** `feat: scaffold electron app shell`.

## Task 2: Storage paths (installer vs portable)

**Files:**
- Create: `src/main/storage/paths.ts`
- Test: `tests/main/paths.test.ts`

**Interfaces:**
- Produces: `resolveStorageRoot(opts: { isPackaged: boolean; portableMarkerExists: boolean; execDir: string; appDataDir: string }): string`. Portable → `join(execDir, 'data')`; else → `join(appDataDir, 'Outreach')`. Also `resolveLogDir(root)`, `resolveBrowserProfileDir(root)`.
- In `src/main/index.ts`, detect portable at startup by `existsSync(join(dirname(process.execPath), 'portable.marker'))`.

- [ ] **Step 1: Write failing tests** covering: dev mode → appData; packaged installer → appData; portable marker → `execDir/data` (Review Focus 1); no `%APPDATA%` usage in portable mode.
- [ ] **Step 2: Run** `npx vitest run tests/main/paths.test.ts` → FAIL.
- [ ] **Step 3: Implement `resolveStorageRoot`** as pure function; wire into `index.ts` (create dirs at startup).
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: portable-aware storage paths`.

## Task 3: Database, migrations, settings/profile repositories

**Files:**
- Create: `src/main/db/database.ts`, `src/main/db/migrations/001_init.sql`, `src/main/db/repositories/{settings,profile}.ts`
- Test: `tests/main/db.test.ts`

**Interfaces:**
- Produces: `openDatabase(filePath: string): Database.Database` (applies migrations, WAL, foreign keys on); `getSetting(db,key): string|null`, `setSetting(db,key,value)`, `getProfile(db)`, `upsertProfile(db, profile)`.
- Schema (all v1 tables; exact columns from spec §5): `profile`, `resumes`, `job_sources`, `saved_searches`, `jobs` (incl. `company_domain`, `apply_method`, `apply_url`, `saved_at`, `hidden_at`, `dedupe_hash` UNIQUE), `contacts`, `applications`, `emails`, `email_templates`, `ats_reports` (incl. `ats_profile`), `project_ideas`, `settings`, `ai_calls`. Add indexes on `jobs(company)`, `jobs(posted_at)`, `contacts(job_id)`, `emails(sent_at)`, `ats_reports(job_id, resume_id)`.

- [ ] **Step 1: Write failing test** — open `:memory:`; assert all table names exist from `sqlite_master`; settings roundtrip; profile upsert roundtrip.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement migration SQL + `database.ts` + repos.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: sqlite schema and core repositories`.

## Task 4: Secret store

**Files:**
- Create: `src/main/secrets/secretStore.ts`
- Test: `tests/main/secrets.test.ts`

**Interfaces:**
- Produces: `interface SecretStore { get(key): Promise<string|null>; set(key,value): Promise<void>; delete(key): Promise<void>; }`; `createMemorySecretStore(): SecretStore`; `createKeytarSecretStore(service='outreach'): SecretStore`. Keys namespaced `ai.openai.apiKey`, `gmail.appPassword`, `data.adzuna.key`, etc.
- Renderer secret IPC must only expose `has(key)` and `set(key,value)` — never `get` (spec §11).

- [ ] **Step 1: Write failing tests** for the in-memory store: set/get/delete, namespacing, missing key → null.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement memory + keytar stores** (keytar imported dynamically; not unit-tested).
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: secret store with keytar backend`.

## Task 5: Typed IPC contracts, router, preload bridge

**Files:**
- Create: `src/shared/ipc.ts`, `src/main/ipc/router.ts`, `src/preload/index.ts`, `src/renderer/lib/ipc.ts`
- Test: `tests/main/ipc.test.ts`

**Interfaces:**
- Produces: `ipcContracts` — zod-validated map of channels: `app:info`, `settings:get|set`, `secrets:has|set|delete`, `profile:get|set`, `resumes:list|import|remove|setDefault`, `ai:test`, `jobs:query|get|save|hide`, `contacts:list|find|add`, `ats:scoreResume|reportForJob`, `emails:generate|send|list`, `applications:list|create|update`, `sources:list|upsert|runSearch`, `savedSearches:*`, `projects:suggest|list`, `wizard:gmailTest`. Each: `{ request: ZodSchema, response: ZodSchema }`.
- `registerRouter(db, secrets, deps)` returns `{ handle(channel: string, payload: unknown): Promise<unknown> }` (pure dispatch, testable); `src/main/index.ts` binds it to `ipcMain.handle('invoke')`; preload exposes `window.api.invoke(channel, payload)`.

- [ ] **Step 1: Write failing tests** — unknown channel rejects; invalid payload rejects with zod message; valid stub channel returns typed response.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement contracts + router + preload/renderer client.**
- [ ] **Step 4: Run** tests pass; typecheck.
- [ ] **Step 5: Commit** `feat: typed ipc bridge`.

## Task 6: AI layer — interface, OpenAI and OpenRouter adapters

**Files:**
- Create: `src/main/ai/types.ts`, `src/main/ai/providers/openai.ts`, `src/main/ai/providers/openrouter.ts`, `src/main/ai/registry.ts`
- Test: `tests/main/ai-openai.test.ts`

**Interfaces:**
- Produces: `ChatMessage`, `ChatOptions { json?: boolean; maxTokens?: number }`, `AIProvider { id: string; chat(messages, opts?): Promise<string> }`; `createOpenAIProvider({ apiKey, model, baseUrl? }): AIProvider`; OpenRouter reuses the OpenAI-compatible shape with `baseUrl: 'https://openrouter.ai/api/v1'`; `AIError { code: 'auth'|'rate_limit'|'network'|'bad_response'; message }`.

- [ ] **Step 1: Write failing tests** with mocked `fetch`: request URL/body (model, messages, `response_format` when `json:true`); parses `choices[0].message.content`; maps 401→auth, 429→rate_limit, non-JSON→bad_response.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement adapters** using global fetch; throw normalized `AIError`.
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: openai-compatible ai providers`.

## Task 7: AI layer — Anthropic, Gemini, Ollama adapters

**Files:**
- Create: `src/main/ai/providers/{anthropic,gemini,ollama}.ts`
- Test: `tests/main/ai-others.test.ts`

**Interfaces:**
- Produces: `createAnthropicProvider({ apiKey, model })` (`/v1/messages`, system message extracted), `createGeminiProvider({ apiKey, model })` (`:generateContent`, `contents` mapping, JSON via `responseMimeType`), `createOllamaProvider({ baseUrl='http://localhost:11434', model })` (`/api/chat`, stream:false).

- [ ] **Step 1: Write failing tests** with mocked fetch for each provider: correct URL/auth header/body mapping, content extraction, error normalization.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement three adapters.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: anthropic, gemini, ollama adapters`.

## Task 8: Resume parsing and library

**Files:**
- Create: `src/main/resumes/parse.ts`, `src/main/db/repositories/resumes.ts`
- Test: `tests/main/resume-parse.test.ts`, fixtures in `tests/fixtures/resumes/`

**Interfaces:**
- Produces: `parseResumeFile(filePath: string): Promise<{ text: string; kind: 'pdf'|'docx'|'txt' }>` — pdfjs-dist for PDF, mammoth for DOCX, raw read for TXT/MD. Throws `ResumeParseError('empty_text')` when extracted text < 50 chars after trim (Review Focus 3). Repo: `importResume(db, { name, filePath, text, makeDefault })`, `listResumes(db)`, `removeResume`, `setDefaultResume(db, id)`, `getDefaultResume(db)`.

- [ ] **Step 1: Write failing tests** — txt content parsed; fixture DOCX parsed; scanned-style empty PDF → `ResumeParseError('empty_text')` (Review Focus 3); setDefault unsets previous default.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement parser + repo.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: resume parsing and library`.

## Task 9: Gmail mailer — transport, test connection, caps, duplicate guard

**Files:**
- Create: `src/main/mailer/smtp.ts`, `src/main/mailer/mailer.ts`
- Test: `tests/main/mailer.test.ts`

**Interfaces:**
- Produces: `normalizeAppPassword(raw: string): string` (strips all whitespace — Review Focus 2); `interface Mailer { testConnection(): Promise<{ok:true}|{ok:false,error:string}>; send(input: {to,subject,body,attachmentPath?}, opts:{jobId?:number}): Promise<{messageId:string}> }`; `createMailer({ db, user, getAppPassword, transport? })` where `transport` is injectable for tests (nodemailer transport in prod: `smtp.gmail.com`, 465 secure). Enforces daily cap (setting `email.dailyCap`, default 30, max 50) counted from `emails.sent_at` last 24h; prevents sending same `to` for same `jobId` twice within 7 days.

- [ ] **Step 1: Write failing tests** — spaced password normalized (`'abcd efgh ijkl mnop'` → `'abcdefghijklmnop'`) (Review Focus 2); send records `emails` row status sent with messageId; cap 2 blocks third send with `CapExceededError`; duplicate to+job blocked; transport error records status failed and rethrows.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement smtp + mailer** with fake transport in tests.
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: gmail smtp mailer with guardrails`.

## Task 10: First-run wizard UI

**Files:**
- Create: `src/renderer/pages/Onboarding.tsx`, `src/renderer/stores/wizard.ts`, `src/renderer/components/StepHeader.tsx`
- Test: `tests/main/onboarding.test.tsx` (Testing Library + mocked `window.api`)

**Interfaces:**
- Consumes: `window.api.invoke('resumes:import')`, `('secrets:set')`, `('wizard:gmailTest')`, `('settings:set')`.
- Produces: four steps — Resume (import + default), AI key (provider select + optional skip), Gmail (instructions for 2FA + App Password, paste, **Test connection**), Done. Resumable: reads `settings.get('wizard.completedSteps')`. Never blocks: every step skippable; completion sets `settings.set('wizard.completed', 'true')`.

- [ ] **Step 1: Write failing tests** — skip AI proceeds to Gmail step; gmail test failure shows actionable message and allows retry; all steps skipped still marks wizard complete but app shows setup checklist.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement wizard UI + IPC handlers `resumes:import`, `wizard:gmailTest`.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: first-run setup wizard`.

## Task 11: Source types, registry, HTTP helper, normalize/dedupe

**Files:**
- Create: `src/main/sources/types.ts`, `src/main/sources/registry.ts`, `src/main/sources/http.ts`, `src/main/sources/normalize.ts`
- Test: `tests/main/source-core.test.ts`

**Interfaces:**
- Produces: `SavedSearchQuery { keywords: string; location?: string }`; `JobSource { id: string; kind: 'discover'|'company'; search(query, opts?): Promise<NormalizedJob[]>; fetchForCompany?(slug): Promise<NormalizedJob[]> }`; `httpJson<T>(url, init?, opts?{timeoutMs=15000, retries=1})` throwing `SourceError`; `normalizeJob(raw, sourceId): NormalizedJob`; `dedupeHash(job: NormalizedJob): string` (sha1 of lowercase `company|title|location`); `insertNormalizedJobs(db, sourceId, jobs): {inserted:number; skipped:number}` using the UNIQUE constraints.

- [ ] **Step 1: Write failing tests** — dedupe hash stable across whitespace/case; invalid URL rejects; duplicate insert skipped; second source with same dedupe_hash → skipped.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: job source core`.

## Task 12: Adapters — Adzuna + Jooble (BYOK APIs)

**Files:**
- Create: `src/main/sources/adapters/{adzuna,jooble}.ts`
- Test: `tests/main/adapters-http.test.ts` with fixtures `tests/fixtures/json/adzuna.json`, `jooble.json`

**Interfaces:**
- Produces: `createAdzunaSource({ appId, appKey, country='in' })`; `createJoobleSource({ apiKey, country='in' })`. Map responses to `NormalizedJob`; `jobType` from title/description keywords; `applyMethod` left to Task 15 classifier; requests rate-limited to ≥ 1 req/sec.

- [ ] **Step 1: Write failing tests** — fixture responses map to normalized fields (title, company, description, url, salary text); missing keys raise config error; page query included.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement adapters.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: adzuna and jooble adapters`.

## Task 13: Adapters — Remotive, RemoteOK, Himalayas

**Files:**
- Create: `src/main/sources/adapters/{remotive,remoteok,himalayas}.ts`
- Test: `tests/main/adapters-remote.test.ts` with fixtures

**Interfaces:**
- Produces: keyless adapters implementing `JobSource`; all map to `NormalizedJob` with `location` remote-friendly and `jobType` internship only when title says intern.

- [ ] **Step 1: Write failing tests** using captured fixtures for each.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement adapters.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: remote board adapters`.

## Task 14: Adapters — Greenhouse, Lever, Ashby (company feeds)

**Files:**
- Create: `src/main/sources/adapters/{greenhouse,lever,ashby}.ts`
- Test: `tests/main/adapters-ats.test.ts`

**Interfaces:**
- Produces: keyless `kind: 'company'` sources; `fetchForCompany(slug)`; Greenhouse board API (`boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`), Lever postings API, Ashby public job board API. Return empty list on 404 slug.

- [ ] **Step 1: Write failing tests** with fixtures; 404 → `[]`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: ats feed adapters`.

## Task 15: Fresher filter + apply-route classifier

**Files:**
- Create: `src/main/matching/experience.ts`, `src/main/matching/applyRoute.ts`
- Test: `tests/main/experience.test.ts`, `tests/main/apply-route.test.ts`

**Interfaces:**
- Produces: `parseExperience(text: string|null): { minYears: number|null; maxYears: number|null }` handling `Fresher`, `0-2 years`, `0 – 1 Yrs`, `2+ years`, `1-3 yrs`, missing (Review Focus 4); `isFresher(job, thresholdYears=2): boolean` — true when `minYears` null or ≤ threshold; `classifyApplyRoute({ description, url, contacts }): { method: ApplyMethod; applyUrl: string|null }` — email if a regex email exists in description, external if url/domain matches common portals, walk_in if description says walk-in, else unknown. Runs on insert so stored `jobs.apply_method` stays fresh.

- [ ] **Step 1: Write failing tests** for every Review Focus 4 string; classification matrix (hr@ email → email; `myworkdayjobs.com` link → external; "Walk-in drive" → walk_in; none → unknown).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: fresher filter and apply route classifier`.

## Task 16: Scheduler, saved searches, source health

**Files:**
- Create: `src/main/scheduler/scheduler.ts`, `src/main/db/repositories/sources.ts`, `src/main/db/repositories/savedSearches.ts`
- Test: `tests/main/scheduler.test.ts`

**Interfaces:**
- Produces: `createScheduler({ db, sources, now?, onRunComplete? })` with `start()/stop()`, `tick()` (runs due saved searches), `runSearch(savedSearchId)`. In-session only (spec §6). Per source daily request cap setting `source.dailyCap` default 50. Health: `healthy` → `challenged` after a `ChallengeError`, `disabled` after 3 consecutive failures; exposed in `sources:list`.

- [ ] **Step 1: Write failing tests** with injected clock: due search runs once; not-due skipped; challenge marks `challenged` and surfaces state; 3 failures → `disabled`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement scheduler + repos.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: in-session scheduler and source health`.

## Task 17: Keyword extraction + skills dictionary

**Files:**
- Create: `src/main/matching/keywords.ts`, `resources/skills-dictionary.json`
- Test: `tests/main/keywords.test.ts`

**Interfaces:**
- Produces: `extractKeywords(text: string, opts?): string[]` (lowercase, tokenize, stopwords, unigrams+bigrams, dictionary-aware); `loadSkillsDictionary(): Set<string>`; `coverage(resumeKeywords: Set<string>, jdKeywords: Set<string>): { matched: string[]; missing: string[]; percent: number }`.

- [ ] **Step 1: Write failing tests** — stopwords removed; bigram `machine learning` kept; dictionary terms survive (`javascript`, `python`); coverage math (matched/total).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with a starter dictionary (~150 common fresher-role skills). Contents are builder-owned (spec §13).
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: keyword extraction and skills dictionary`.

## Task 18: Deterministic ATS/match engine + company ATS profiles

**Files:**
- Create: `src/main/ats/engine.ts`, `src/main/ats/profiles.ts`
- Test: `tests/main/ats-engine.test.ts`, `tests/main/ats-profiles.test.ts`

**Interfaces:**
- Produces: `AtsProfileId = 'generic'|'greenhouse'|'lever'|'ashby'|'workday'|'taleo'|'icims'|'smartrecruiters'|'bamboohr'`; `detectAtsProfile(url: string): AtsProfileId` (host map incl. `myworkdayjobs.com`, `taleo.net`, `icims.com`); `ATS_PROFILES: Record<AtsProfileId, { label; formatRules: FormatRule[]; weights: ScoreWeights }>`; `scoreResume({ resumeText, jdText, profile? }): AtsResult` — `{ score 0-100, matchedKeywords, missingKeywords, checklist: AtsCheck[], fixes: string[], profile }`. Fresher profile: Education/Projects/Skills/Certifications required; Work Experience optional; internships count. All deterministic, offline. No default resume + no JD → throws `AtsInputError`; callers handle null score.

- [ ] **Step 1: Write failing tests** — JD-only score; resume missing Projects fails that check with a fix line; Workday/Taleo profiles flag tables and multi-column layouts (fixtures); detection matrix; deterministic across runs (same input → same output).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement engine + profiles + detection.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: deterministic ats engine with company profiles`.

## Task 19: Match-score cache + jobs query layer

**Files:**
- Create: `src/main/db/repositories/jobs.ts`, `src/main/db/repositories/ats.ts`
- Test: `tests/main/jobs-query.test.ts`

**Interfaces:**
- Produces: `saveAtsReport(db, report)`; `latestScoresForResume(db, resumeId): Map<jobId, number>`; `queryJobs(db, filter: JobFilter): JobListItem[]` — filters: `query`, `location`, `sources`, `jobType`, `savedOnly`, `includeHidden`, `minMatch`; default order: `match_score DESC NULLS LAST, posted_at DESC` (Review Focus 5: no default resume → `matchScore: null`, list still returns). `getJobDetail(db, id)`, `markSaved`, `markHidden`. Cache invalidation: deleting/setting default resume deletes `ats_reports` rows for that resume (call from repo).

- [ ] **Step 1: Write failing tests** — without resume all scores null and order by posted_at (Review Focus 5); with scores, sort desc; `minMatch` filters; hidden excluded unless flag; match recomputed when default resume changes (old cache gone).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: jobs query with match-first ordering`.

## Task 20: Jobs board UI

**Files:**
- Create: `src/renderer/pages/Jobs.tsx`, `src/renderer/components/JobCard.tsx`, `src/renderer/stores/jobs.ts`
- Test: `tests/main/jobs-board.test.tsx`

**Interfaces:**
- Consumes: `jobs:query`, `jobs:save`, `jobs:hide`, `resumes:setDefault`.
- Produces: filters bar (search text, location, source, type, saved-only, min-match slider), match-first default sort, empty state (`No jobs yet — add a source`), card shows title/company/location/type/apply-route badge/match badge or `—` when null.

- [ ] **Step 1: Write failing tests** — renders cards from mocked IPC; `—` when matchScore null; min-match slider sends filter; empty state copy.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement board UI.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: match-first jobs board ui`.

## Task 21: Job detail UI + manual actions

**Files:**
- Create: `src/renderer/pages/JobDetail.tsx`, `src/renderer/components/StatusBadge.tsx`
- Test: `tests/main/job-detail.test.tsx`

**Interfaces:**
- Consumes: `jobs:get`, `jobs:save`, `jobs:hide`, `contacts:list`, `applications:create` (manual applied for external/walk-in), `emails:generate` navigation.
- Produces: detail view with JD, apply-route panel — email → "Compose application email"; external → "Open application link" (`shell.openExternal`) + "Mark as applied"; walk_in/offline → instructions; unknown → both options. Explicit confirm before marking applied.

- [ ] **Step 1: Write failing tests** — external route opens link (mocked) and does not render composer CTA; email route shows composer CTA; mark-applied confirmation.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: job detail with apply routes`.

## Task 22: Patchright browser manager

**Files:**
- Create: `src/main/sources/browser.ts`
- Test: `tests/main/browser-manager.test.ts` (state machine only; chromium launch is manual QA)

**Interfaces:**
- Produces: `createBrowserManager({ profileDir, headed=false })` → `getPage(url): Promise<Page>` (lazy-launch persistent context with `channel:'chrome'`, fallback `'msedge'`), `requestChallenge(sourceId)`/`resolveChallenge()` events consumed by IPC `sources:list` (health `challenged`), `close()`. `ChallengeError` thrown when a page looks like a bot wall (selector/title heuristics). Bounded wait: challenge state exposes `deadlineMs` (10 min) after which the run fails cleanly.

- [ ] **Step 1: Write failing tests** — challenge transitions healthy→challenged→healthy(resolve) and timeout→failure; lazy launch only once (`launchCount` via injected factory).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement with injected browser factory** so tests never launch Chrome.
- [ ] **Step 4: Run** tests pass; manual QA: launch headed Chrome on Naukri homepage and close.
- [ ] **Step 5: Commit** `feat: patchright browser manager with challenge pause`.

## Task 23: Contact email extraction, domain resolver, Hunter adapter

**Files:**
- Create: `src/main/contacts/emails.ts`, `src/main/contacts/domain.ts`, `src/main/contacts/hunter.ts`, `src/main/db/repositories/contacts.ts`
- Test: `tests/main/contacts.test.ts`

**Interfaces:**
- Produces: `extractEmails(text): {email, context}[]` (regex, skip image-like/false positives, rank hr/careers/recruitment highest); `resolveCompanyDomain({company, jdText, fetchFn}): Promise<string|null>` — JD URL/email domain first, then slug guesses `.com|.in|.co.in` verified by HTTP 200 (no paid search API); `createHunterSource({ apiKey, fetchFn })` domain-search → contacts with confidence; repo `listContacts(db, jobId)`, `addContact(db, ...)`, `upsertContacts`.

- [ ] **Step 1: Write failing tests** — extraction ranks `hr@` above `founder@`; rejects `noreply@`; domain from JD email then slug guess with mocked fetch (first guess 404 → second 200); Hunter fixture mapping; contact dedupe by email per job.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: contact discovery core`.

## Task 24: Company website contact crawl

**Files:**
- Create: `src/main/contacts/crawl.ts`
- Test: `tests/main/contacts-crawl.test.ts` with HTML fixtures

**Interfaces:**
- Produces: `crawlWebsiteContacts(domain, { getPage }): Promise<RawContact[]>` — visits `/`, `/contact`, `/about`, `/careers`; extracts `mailto:` + regex emails; dedupes; returns `{ email, source:'website', confidence }`. `getPage` injected from Task 22 manager.

- [ ] **Step 1: Write failing tests** — fixture pages parsed; only company-domain emails kept; `mailto:` decoded; no emails → `[]`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: website contact crawler`.

## Task 25: ATS report UI

**Files:**
- Create: `src/renderer/pages/Ats.tsx`, `src/renderer/components/AtsScore.tsx`
- Test: `tests/main/ats-ui.test.tsx`

**Interfaces:**
- Consumes: `ats:scoreResume`, `ats:reportForJob`.
- Produces: paste-JD or use-a-job flow; shows detected company profile label + override dropdown; 0–100 score, matched/missing keyword chips, checklist, fixes; "AI suggestions" button disabled when no AI key (with explanation); no default resume → guided CTA, not an error.

- [ ] **Step 1: Write failing tests** — report renders profile label; override changes selected profile in the request; missing resume shows CTA.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement UI.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: ats report ui`.

## Task 26: Email generator (fresher presets)

**Files:**
- Create: `src/main/emails/generator.ts`
- Test: `tests/main/email-generator.test.ts`

**Interfaces:**
- Produces: `generateEmail({ provider, jdText, resumeText, profile, basis, tone, length }): Promise<EmailDraft {subject, body}>`; prompt enforces: no fabricated experience, use education/projects/internships/certifications, short respectful tone, English, ask for consideration with resume attached; JSON output parsed with fallback (strip fences) and `AIError('bad_response')` on failure.

- [ ] **Step 1: Write failing tests** with a fake provider — JSON response parsed; fenced JSON parsed; prompt contains job title/company and basis instruction; non-JSON fails with bad_response.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement prompt builder + parser.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: fresher email generator`.

## Task 27: Email composer UI + send flow

**Files:**
- Create: `src/renderer/pages/Compose.tsx`, `src/renderer/stores/compose.ts`
- Test: `tests/main/compose.test.tsx`

**Interfaces:**
- Consumes: `emails:generate`, `contacts:list`, `resumes:list`, `emails:send`.
- Produces: contact picker (with source/confidence), basis/tone/length controls, generated draft editable, template save (via `settings` JSON `email.templates`), resume attachment picker, review-before-send confirmation showing recipient + subject, success toast with messageId, failed-send actionable error. Send blocked with explanation when no contact selected.

- [ ] **Step 1: Write failing tests** — generate fills fields; send requires confirmation; missing contact disables send with message; success toast.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: email composer and send flow`.

## Task 28: Tracker and follow-ups

**Files:**
- Create: `src/renderer/pages/Tracker.tsx`, `src/main/db/repositories/applications.ts`, `src/main/mailer/followups.ts`
- Test: `tests/main/tracker.test.ts`, `tests/main/followups.test.ts`

**Interfaces:**
- Produces: application statuses `applied|replied|interview|offer|rejected|withdrawn`; `createApplication(db,{jobId,status})`, `listApplications`, `updateApplicationStatus`; follow-up `dueFollowUps(db, now)` (default 5 days after applied, setting `followup.days`); tracker board with manual status editing for externally applied jobs; follow-up CTA opens compose prefilled `Re: {original subject}` + same recipient.

- [ ] **Step 1: Write failing tests** — status transitions; due follow-up detection with injected clock; manual applied (external) appears in tracker.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement repos + UI + follow-up suggestions.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: application tracker and follow-ups`.

## Task 29: AI project suggestions

**Files:**
- Create: `src/main/projects/suggest.ts`, `src/main/db/repositories/projects.ts`, `src/renderer/components/ProjectIdeas.tsx`
- Test: `tests/main/projects.test.ts`

**Interfaces:**
- Produces: `suggestProjects({ provider, jobTitle, jdText, resumeText }): Promise<ProjectIdea[]>` where `ProjectIdea { title, summary, stack: string[], features: string[], resumeBullets: string[] }` — 1–3 fresher-scale, buildable ideas; prompt forbids company/work experience claims. Repo `saveProjectIdeas(db, jobId, ideas)`, `listProjectIdeas(db, jobId)`. UI panel on job detail + ATS page.

- [ ] **Step 1: Write failing tests** — fake provider JSON → parsed ideas; invalid JSON → AIError; prompt asserts "fresher-scale" and "no fabricated experience".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: project suggestions`.

## Task 30: Naukri adapter (experimental)

**Files:**
- Create: `src/main/sources/adapters/naukri.ts`
- Test: `tests/main/adapters-naukri.test.ts` with HTML fixture

**Interfaces:**
- Consumes: `getPage` from Task 22.
- Produces: `createNaukriSource({ getPage })`; search URL `https://www.naukri.com/{keywords}-jobs{-location}`; parses job cards + detail links from fixture; `ChallengeError` propagates to scheduler health. Opt-in source (config `enabled` false by default). No login.

- [ ] **Step 1: Write failing tests** — fixture list page parsed (title/company/location/experience/url); challenge markup throws `ChallengeError`; pagination URL built.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement parser + adapter.**
- [ ] **Step 4: Run** tests pass; manual QA with headed Chrome (documented in PR).
- [ ] **Step 5: Commit** `feat: naukri adapter (experimental)`.

## Task 31: Internshala + Unstop adapters (experimental)

**Files:**
- Create: `src/main/sources/adapters/{internshala,unstop}.ts`
- Test: `tests/main/adapters-india.test.ts` with fixtures

**Interfaces:**
- Produces: `createInternshalaSource({ getPage })` (internships + fresher jobs; `jobType` from URL/type badge), `createUnstopSource({ getPage })` (jobs/internships/hackathons; `jobType` mapping). Both opt-in, labeled Experimental, propagate `ChallengeError`.

- [ ] **Step 1: Write failing tests** — fixtures parsed; internship/job typing correct; challenge detection.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests pass.
- [ ] **Step 5: Commit** `feat: internshala and unstop adapters`.

## Task 32: Packaging, auto-update, CI

**Files:**
- Create: `electron-builder.yml`, `.github/workflows/ci.yml`, portable marker packaging script
- Modify: `src/main/index.ts` (auto-update only when `!portable && app.isPackaged`)

**Interfaces:**
- Produces: NSIS installer + portable zip builds; portable artifact includes `portable.marker` next to exe; `electron-updater` configured for GitHub releases, disabled in portable mode. CI runs lint, typecheck, tests, `electron-builder --win nsis portable`.

- [ ] **Step 1: Verify storage decision** — unit test asserts auto-update is not initialized when portable (export `shouldEnableAutoUpdate({ portable, isPackaged })` and test in `tests/main/paths.test.ts`).
- [ ] **Step 2: Run** tests.
- [ ] **Step 3: Implement builder config + CI + marker script.**
- [ ] **Step 4: Build** `npm run dist` produces both artifacts; install and launch manually.
- [ ] **Step 5: Commit** `chore: packaging and ci`.

## Task 33: Docs, license, contributor guide

**Files:**
- Create: `README.md`, `CONTRIBUTING.md`, `LICENSE` (MIT), `docs/disclaimers.md`, `.github/ISSUE_TEMPLATE/*`

**Interfaces:**
- Produces: README with setup steps, BYOK explanation, Gmail App Password guide (2FA + password + Test connection), Gmail limits (500/day, app caps 30 default / 50 max), scraping disclaimer, portable/installer data paths; CONTRIBUTING includes "add a job source adapter" guide referencing `JobSource` and fixtures; disclaimers for scraping ToS and cold-email deliverability.

- [ ] **Step 1: Write docs** (no test; content review).
- [ ] **Step 2: Verify links** `npx markdown-link-check README.md CONTRIBUTING.md` (or manual check) and `npm run typecheck`.
- [ ] **Step 3: Commit** `docs: readme, contributing, license, disclaimers`.

---

## Self-Review Notes (completed by plan author)

- **Spec coverage:** every goal G1–G11 maps to tasks: G1→11–14,30,31; G2→15; G3→19,20; G4→15,21; G5→23,24; G6→26,27; G7→28; G8→17,18,25; G9→29; G10→architecture + offline tests; G11→32,33. Non-goals respected (no auto-apply, no external form handling, no Python). Update paths: portable/auto-update in 2/32; Gmail spaced password in 9; scanned PDF in 8; experience strings in 15; null match score in 19–20.
- **Type consistency:** `NormalizedJob`, `JobFilter`, `JobListItem`, `AtsResult`, `AtsProfileId`, `EmailDraft`, `Mailer`, `SecretStore` defined once in Tasks 6/11/18/9/4 and referenced by later tasks.
- **Proportion:** plan documents interfaces and tests; no implementation bodies except schema/decision values.
