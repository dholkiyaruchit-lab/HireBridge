<p align="center">
  <img src="build/icon.png" alt="HireBridge logo" width="128" />
</p>

# HireBridge

**Your bridge from fresher to first job.**

HireBridge is a free, open-source Windows desktop app built for freshers in India (roughly 0–2 years of experience). It finds fresher and internship roles across many sources, ranks them by how well they match your resume, finds HR contact emails, drafts and sends tailored application emails from your own Gmail, checks ATS compatibility, and tracks every application — all locally on your PC. No server, no cloud, no telemetry, no account.

HireBridge is MIT-licensed. See [LICENSE](LICENSE).

## What HireBridge does

**Discover**
- Search boards: Remotive, RemoteOK, Himalayas (free, keyless)
- Company feeds: Greenhouse, Lever, Ashby — add company slugs and watch their boards
- BYOK boards: Adzuna and Jooble (your free API keys)
- Experimental scrapers (opt-in, off by default): Naukri, Internshala, Unstop
- Saved searches run automatically while the app is open; every source has a health state and a daily request cap

**Match & check**
- Jobs board ranked by deterministic resume ↔ JD match score (no AI cost), with text/location/source/type filters, a minimum-match slider, and CSV export
- Fresher-aware filtering: experience requirements are parsed (“Fresher”, “0–2 years”, “2+ years”…) and roles above your level are filtered out
- ATS checker with company profiles (Greenhouse, Lever, Ashby, Workday, Taleo, iCIMS, SmartRecruiters, BambooHR), plus side-by-side resume comparison

**Apply**
- Every job is classified by apply route: **email** (fully in-app), **external link** (opens in your browser), **walk-in/offline** (instructions shown), or **unknown** (both options offered)
- **Find contacts** per job: emails from the JD, a crawl of the company website, and optional Hunter.io lookup — with source and confidence shown
- AI-drafted, JD-tailored application emails you review before sending via your Gmail, with your resume attached

**Track & grow**
- Application tracker with statuses (Applied → Replied → Interview → Offer/Rejected/Withdrawn), manual tracking for externally applied jobs, and follow-up reminders
- AI project suggestions tailored to a job, and a roadmap.sh-style learning roadmap (Foundations → Core skills → Job-ready practice) with tick-off progress — from a pasted JD, a saved job, or just a target role like “Backend Developer”

## Quick start

1. Download the installer or the portable zip from the project releases and launch HireBridge.
2. Follow the first-run wizard (every step skippable and resumable):
   1. **Resume** — PDF, DOCX, TXT, or MD. Use a text-based file; scanned/image PDFs can’t be read.
   2. **AI key (optional)** — see [AI providers (BYOK)](#ai-providers-byok) below.
   3. **Gmail** — see [Connect Gmail](#connect-gmail) below.
3. Go to **Sources**, confirm the keyless boards are enabled, add a saved search (e.g. keywords `react developer`), and hit **Run now**. Jobs appear on the **Jobs** board, ranked by match.

Tips while you explore:

- Press **`/`** on the Jobs page to jump to search. **Export CSV** buttons on Jobs and Tracker download what you’re viewing.
- In **ATS check**, tick **Compare two resumes** to score the same JD against two resumes side by side.
- In **Roadmap**, choose **Role goal (no JD)** and just type a role — no job description needed.

## AI providers (BYOK)

HireBridge never pays for AI and holds no shared account. **Bring your own key** for the AI features (email drafting, project suggestions, learning plans, roadmaps). Everything else — discovery, match scoring, ATS checks, tracking — works fully offline with no key.

| Provider | Needs | Notes |
| --- | --- | --- |
| OpenAI | API key | e.g. `gpt-4o-mini` |
| Anthropic (Claude) | API key | |
| Google Gemini | API key | |
| OpenRouter | API key | |
| NVIDIA NIM | `nvapi-…` key from build.nvidia.com | Endpoint `integrate.api.nvidia.com/v1`, e.g. model `meta/llama-3.3-70b-instruct` |
| Ollama | Nothing (local) | Runs models on your PC, e.g. `llama3.1` |
| OpenCode (local server) | Nothing, or your OpenCode server password | Reuses the providers/models you already configured in OpenCode. Start `opencode serve` first (default `http://127.0.0.1:4096`); optionally set Model to `provider/model` |

Configure providers in **Settings → AI provider**, then use **Test AI connection** to verify. Keys are stored in Windows Credential Manager — never in a plaintext file — and are sent only to the provider you chose.

## Connect Gmail

Sending uses Gmail SMTP from your own account with an **App Password**:

1. Turn on **2-Step Verification** in your Google Account.
2. Create an app password for Mail at `myaccount.google.com/apppasswords`.
3. Paste the 16-character password in HireBridge Settings → Gmail (spaces are fine — they’re stripped) and click **Test connection**.

Limits to know:

- Gmail’s free sending limit is roughly **500 emails/day**.
- HireBridge caps sends at **30/day by default (50 max)** and blocks re-sending to the same contact about the same job within 7 days, to protect your sender reputation.
- Nothing sends without your review: every email goes through Generate → Edit → Review (recipient + subject) → Confirm send.

Your App Password lives in Windows Credential Manager. HireBridge is only the SMTP client — no local mail server, no cloud relay.

## Data & privacy

- **Installer build:** data in `%APPDATA%\HireBridge` (database, logs, browser profile). Auto-update is on for packaged installer builds only.
- **Portable build:** unzip anywhere; the folder contains `portable.marker` next to the exe and data lives in `data\` beside it — move the folder to a USB stick and take everything with you. Portable builds never auto-update.
- Secrets (AI keys, Gmail App Password, Hunter/Adzuna/Jooble keys) live in **Windows Credential Manager**.
- The app works offline except for calls you trigger: job sources, your AI provider, Gmail SMTP, company-site contact crawling, and (installer builds) update checks.

Please read [docs/disclaimers.md](docs/disclaimers.md) before enabling experimental scrapers or sending at volume.

## Build from source

Prerequisites: Windows 10/11, Node.js 22+, and (for packaging) the Windows SDK + Visual Studio Build Tools.

```powershell
npm install
npm run rebuild:node   # if install scripts were skipped, build better-sqlite3 for tests
npm test               # full offline test suite
npm run typecheck
npm run dev            # run the app in development (rebuilds native module for Electron)
npm run build          # production build into out/
npm run dist           # NSIS installer + portable zip into release/
```

Notes:

- The native SQLite module must match its runtime: `npm run rebuild:node` before tests, `npm run rebuild:electron` before dev/packaging.
- CI (`.github/workflows/ci.yml`) runs typecheck, tests, and the Windows packaging build on `windows-latest`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines, including how to add a new job source adapter.

## Troubleshooting

- **“Resume text is empty” / scanned PDF:** export a text-based PDF, or use DOCX/TXT/MD.
- **Match scores show `—`:** scores appear once a default resume exists. Add one in the wizard or Settings → Resumes.
- **A source shows “challenged”:** the site showed a bot check. Complete it in the browser window HireBridge opens, then retry — or just use another source. Scrapers are experimental (see disclaimers).
- **Gmail test fails:** generate a fresh App Password (old ones stop working when 2-Step Verification changes), paste it again, and retest.
- **OpenCode provider says “could not reach”:** start `opencode serve` in a terminal first; if you set `OPENCODE_SERVER_PASSWORD`, enter the same password as the AI key in Settings.
- **No jobs after adding a search:** check Sources health is `healthy`, the source is enabled, and try **Run now** to see the result/inserted count.

## License

MIT — see [LICENSE](LICENSE). Contributions welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
