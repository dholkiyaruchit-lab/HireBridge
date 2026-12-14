# Contributing to HireBridge

Thanks for helping build a local-first job-hunting tool for freshers. This guide covers setup, project conventions, and how to add a job source.

## Setup

Prerequisites: Windows 10/11, Node.js 22+.

```powershell
npm install
npm run rebuild:node      # if install scripts were skipped, build better-sqlite3 for tests
npm test
npm run typecheck
npm run dev               # rebuilds native modules for Electron first (predev)
```

Useful scripts:

| Command | What it does |
| --- | --- |
| `npm test` | Vitest unit tests (fully offline; no network, no real Gmail/AI calls) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | Currently aliases the typecheck |
| `npm run build` | Builds main/preload/renderer into `out/` |
| `npm run dist` | NSIS installer + portable zip into `release/` (needs Windows SDK) |
| `npm run rebuild:node` | Rebuild `better-sqlite3` for Node (tests) |
| `npm run rebuild:electron` | Rebuild `better-sqlite3` for Electron (dev/packaging) |

## Ground rules

- **Local-first:** no backend, no telemetry, no plaintext secrets. Secrets go through the `SecretStore` (Windows Credential Manager).
- **Deterministic core:** match scores and ATS checks are computed offline by the deterministic engine in `src/main/ats/` — never with AI.
- **No fabricated experience:** AI prompts (email generator, project suggestions) must forbid inventing employment, achievements, or metrics.
- **Review before send:** nothing sends email without explicit user confirmation.
- **Tests with changes:** add/extend Vitest tests for new behavior. Adapters are fixture-driven (`tests/fixtures/json` or `tests/fixtures/html`).

## Adding a job source adapter

Sources implement the `JobSource` interface in `src/main/sources/types.ts`:

```ts
export interface JobSource {
  id: string
  kind: 'discover' | 'company'
  search(query: SavedSearchQuery, opts?: SearchOptions): Promise<NormalizedJob[]>
  fetchForCompany?(slug: string, opts?: SearchOptions): Promise<NormalizedJob[]>
}
```

Steps:

1. **Create the adapter** in `src/main/sources/adapters/<name>.ts` exporting `create<Name>Source(options)`.
   - HTTP boards: build on `httpJson` (`src/main/sources/http.ts`) and the shared helpers in `adapters/shared.ts` (`plainText`, `mapNormalizedJobs`, `inferJobType`, `formatSalaryRange`, …). Respect rate limits (see `src/main/sources/rateLimit.ts`); throw `SourceError('config', …)` when credentials are missing.
   - Company feeds (`kind: 'company'`): implement `fetchForCompany(slug)`; return `[]` on a 404 slug so unknown companies are harmless.
   - Browser boards: accept an injected `getPage(url)` (from the Patchright browser manager in `src/main/sources/browser.ts`), parse cards from `page.content()`, and throw `ChallengeError` (from `src/main/sources/challenge.ts`) when a bot wall appears so the scheduler can mark the source `challenged`. Never ask for platform logins.
2. **Return loose `RawJob` objects** — title, company, location, description, `url`, and whatever the board gives you (`externalId`, `salaryText`, `experienceText`, `postedAt`). Do not hand-roll dedupe hashes, experience parsing, or apply-route classification: `normalizeJob` (`src/main/sources/normalize.ts`) plus the experience/apply-route matchers in `src/main/matching/` handle those centrally on insert.
3. **Add fixtures and tests.** Capture a small sample response/page in `tests/fixtures/json/` or `tests/fixtures/html/`, then add `tests/main/adapters-<name>.test.ts` covering: field mapping, type inference, error cases (missing credentials, 404 slug → `[]`, challenge markup → `ChallengeError`).
4. **Register the source.** Add it to the source registry (`src/main/sources/registry.ts`) and seed its `job_sources` row via the sources repository (`src/main/db/repositories/sources.ts`). API/scraper sources that are opt-in must default to `enabled: false`.
5. **Run the checks:** `npm test`, `npm run typecheck`, `npm run build`.

## Pull request checklist

- [ ] Tests added/updated and passing (`npm test`)
- [ ] `npm run typecheck` clean
- [ ] No new network calls in deterministic paths; AI only behind BYOK provider calls
- [ ] No secrets, tokens, or personal data in fixtures or commits
- [ ] Docs updated (`README.md`) when behavior or setup changes
