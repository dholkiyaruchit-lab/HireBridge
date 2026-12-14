# HireBridge

A local-first Windows desktop app that helps freshers in India find jobs and internships, check resume match, find HR contact emails, send tailored application emails from your own Gmail, and track applications — all on your PC, with no server, no cloud, and no telemetry.

HireBridge is built for early-career job hunters (roughly 0–2 years of experience). It brings the whole loop into one place:

- **Discover** fresher and internship roles from many sources.
- **Rank** jobs by a deterministic resume ↔ job-description match score.
- **Find** a contact email (from the JD, the company website, or optional Hunter.io).
- **Write and send** a tailored application email from your own Gmail — always after your review.
- **Check** ATS compatibility with company-specific profiles (Greenhouse, Lever, Ashby, Workday, Taleo, iCIMS, SmartRecruiters, BambooHR).
- **Track** applications and follow-ups, including jobs you applied to outside the app.

HireBridge is open source under the [MIT License](LICENSE).

## Quick start

1. Download the installer or the portable zip from the project releases.
2. Launch HireBridge and follow the short first-run wizard (every step is skippable and resumable):
   1. **Add your resume** — PDF, DOCX, TXT, or MD. Use a text-based file; scanned/image PDFs cannot be read.
   2. **Add an AI key (optional)** — see [AI keys (BYOK)](#ai-keys-byok) below.
   3. **Connect Gmail** — see [Connect Gmail](#connect-gmail) below.
3. Add or enable a job source, create a saved search, and your board fills with matched fresher roles.

## Job sources

- **Keyless boards & feeds:** Remotive, RemoteOK, Himalayas, and company feeds for Greenhouse, Lever, and Ashby (add company slugs you care about).
- **BYOK APIs:** Adzuna and Jooble (free keys you register yourself).
- **Experimental scrapers (opt-in, off by default):** Naukri, Internshala, and Unstop. These sites sit behind bot detection and can break or slow down. They are never required for the app to work — see [docs/disclaimers.md](docs/disclaimers.md).

HireBridge runs scheduled searches only while the app is open (no background service), with a per-source daily request cap (default 50). Each source shows a health state (healthy / challenged / disabled) and auto-disables after repeated failures so one broken source never blocks the rest.

Every job is classified by how you apply:

- **Email** — fully in-app: generate, review, send, track.
- **External link** — opens in your browser; you complete the form there and can mark it applied manually.
- **Walk-in / offline** — instructions are shown; you handle it in person.
- **Unknown** — both options are offered.

## AI keys (BYOK)

HireBridge never pays for AI and holds no shared account. **Bring your own key** for the features that need AI (email drafting and project suggestions):

- Supported providers: OpenAI, Anthropic (Claude), Gemini, OpenRouter, and Ollama (local, no key needed).
- Keys are stored in **Windows Credential Manager**, never in a plaintext file, and are sent only to the provider you chose.
- Everything else — discovery, match scoring, the ATS checker, tracking, and manual email drafting — works offline with no AI key at all. The ATS score is deterministic and never depends on AI.

## Connect Gmail

Sending uses Gmail SMTP from your own account with an **App Password**:

1. In your Google Account, turn on **2-Step Verification**.
2. Go to the Google Account **App passwords** page (`myaccount.google.com/apppasswords`) and create an app password for Mail.
3. Paste the 16-character password into HireBridge (spaces are fine — they are stripped) and click **Test connection**.

Limits to know about:

- Gmail’s own sending limit for free accounts is roughly **500 emails/day**.
- HireBridge caps sends at **30/day by default (50 max)** to protect your sender reputation, and blocks re-sending to the same contact about the same job within 7 days.
- Every email is review-before-send. The app never sends without your explicit confirmation.

Your Gmail App Password is stored in Windows Credential Manager. HireBridge is the SMTP client only — there is no local mail server and no cloud relay.

## Data and privacy

Everything stays on your PC:

- **Installer build:** data lives in `%APPDATA%\HireBridge` (database, logs, browser profile). Auto-update is on for packaged installer builds only.
- **Portable build:** unzip anywhere; the folder contains `portable.marker` next to the exe and data lives in `data\` beside it, so the whole folder moves on a USB stick. Portable builds never auto-update.
- Secrets (AI keys, Gmail App Password) live in Windows Credential Manager.
- The app works offline except for calls you trigger: job sources, your AI provider, Gmail SMTP, and (installer builds) update checks.

## Build from source

Prerequisites: Windows 10/11 and Node.js 22+.

```powershell
npm install
npm run dev        # electron-rebuild for Electron runs automatically (predev)
npm test           # unit tests (offline)
npm run typecheck
npm run build      # builds out/main, out/preload, out/renderer
npm run dist       # NSIS installer + portable zip into release/
```

Notes:

- If install scripts were skipped (`npm` may block them), approve/rebuild native modules: `npm run rebuild:node` before tests, `npm run rebuild:electron` before running or packaging the Electron app.
- Packaging needs the Windows SDK + Visual Studio Build Tools (for compiling `better-sqlite3`); CI runs on `windows-latest`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines, including how to add a job source.

## Troubleshooting

- **“Resume text is empty” for a PDF:** the PDF is likely scanned/image-only. Export a text-based PDF or use DOCX/TXT.
- **Match scores show `—`:** scores appear once a default resume exists; add one in the wizard or resume settings.
- **A source shows “challenged”:** the site showed a bot check. Complete it in the browser window the app opens, then retry — or just use another source.
- **Gmail test fails:** regenerate a fresh App Password (old ones stop working when 2-Step Verification changes) and paste it again.

## Disclaimers

Scraping and cold-email risks apply — read [docs/disclaimers.md](docs/disclaimers.md) before enabling experimental sources or sending at volume.

## License

MIT — see [LICENSE](LICENSE).
