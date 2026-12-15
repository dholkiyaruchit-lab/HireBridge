import { useEffect, useState } from 'react'
import type { OpenCodeDetection, Profile, Resume } from '../../shared/ipc'
import { invoke } from '../lib/ipc'
import { ErrorNotice, SuccessState } from '../components/StateViews'

type AiProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'ollama'
  | 'nvidia'
  | 'opencode'
type TestStatus = { kind: 'ok' | 'error'; message: string } | null

const AI_PROVIDERS: Array<{ value: AiProviderId; label: string }> = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic (Claude)' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'ollama', label: 'Ollama (local, no key)' },
  { value: 'nvidia', label: 'NVIDIA NIM' },
  { value: 'opencode', label: 'OpenCode (local server)' }
]

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'
const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-50'
const secondaryButtonClass =
  'rounded-md border border-line px-4 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-50'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function StatusLine({ status }: { status: TestStatus }): React.JSX.Element | null {
  if (!status) return null
  if (status.kind === 'error') return <ErrorNotice message={status.message} />
  return (
    <p
      role="status"
      className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
    >
      {status.message}
    </p>
  )
}

export default function Settings(): React.JSX.Element {
  const [profile, setProfile] = useState<Profile>({
    name: '',
    email: '',
    phone: '',
    links: '',
    headline: '',
    summary: ''
  })
  const [gmailUser, setGmailUser] = useState('')
  const [appPassword, setAppPassword] = useState('')
  const [gmailHasPassword, setGmailHasPassword] = useState(false)
  const [gmailStatus, setGmailStatus] = useState<TestStatus>(null)

  const [aiProvider, setAiProvider] = useState<AiProviderId>('openai')
  const [aiModel, setAiModel] = useState('')
  const [aiBaseUrl, setAiBaseUrl] = useState('')
  const [aiApiKey, setAiApiKey] = useState('')
  const [aiHasKey, setAiHasKey] = useState(false)
  const [detectedOpenCode, setDetectedOpenCode] = useState<OpenCodeDetection | null>(null)
  const [aiStatus, setAiStatus] = useState<TestStatus>(null)

  const [emailCap, setEmailCap] = useState('30')
  const [followupDays, setFollowupDays] = useState('5')
  const [sourceCap, setSourceCap] = useState('50')
  const [emailSignature, setEmailSignature] = useState('')
  const [defaultBasis, setDefaultBasis] = useState<'jd' | 'resume' | 'hybrid'>('hybrid')
  const [defaultTone, setDefaultTone] = useState<'formal' | 'friendly'>('formal')
  const [defaultLength, setDefaultLength] = useState<'short' | 'standard'>('standard')

  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [resumes, setResumes] = useState<Resume[]>([])
  const [resumeBusyId, setResumeBusyId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      const keys = [
        'email.user',
        'ai.provider',
        'ai.model',
        'ai.baseUrl',
        'email.dailyCap',
        'followup.days',
        'source.dailyCap',
        'email.signature',
        'composer.basis',
        'composer.tone',
        'composer.length'
      ] as const
      const [profileResult, ...settled] = await Promise.allSettled([
        invoke('profile:get', {}),
        ...keys.map((key) => invoke('settings:get', { key })),
        invoke('secrets:has', { key: 'gmail.appPassword' }),
        invoke('secrets:has', { key: 'ai.apiKey' })
      ])
      if (cancelled) return

      if (profileResult.status === 'fulfilled') setProfile(profileResult.value)
      const settingResults = settled.slice(0, keys.length) as Array<
        PromiseSettledResult<{ value: string | null }>
      >
      const values = new Map<string, string | null>()
      keys.forEach((key, index) => {
        const result = settingResults[index]
        values.set(key, result?.status === 'fulfilled' ? result.value.value : null)
      })
      setGmailUser(values.get('email.user') ?? '')
      const provider = values.get('ai.provider')
      if (
        provider === 'anthropic' ||
        provider === 'gemini' ||
        provider === 'openrouter' ||
        provider === 'ollama' ||
        provider === 'nvidia' ||
        provider === 'opencode'
      ) {
        setAiProvider(provider)
      }
      setAiModel(values.get('ai.model') ?? '')
      setAiBaseUrl(values.get('ai.baseUrl') ?? '')
      setEmailCap(values.get('email.dailyCap') ?? '30')
      setFollowupDays(values.get('followup.days') ?? '5')
      setSourceCap(values.get('source.dailyCap') ?? '50')
      setEmailSignature(values.get('email.signature') ?? '')
      const savedBasis = values.get('composer.basis')
      if (savedBasis === 'jd' || savedBasis === 'resume' || savedBasis === 'hybrid') {
        setDefaultBasis(savedBasis)
      }
      const savedTone = values.get('composer.tone')
      if (savedTone === 'formal' || savedTone === 'friendly') setDefaultTone(savedTone)
      const savedLength = values.get('composer.length')
      if (savedLength === 'short' || savedLength === 'standard') {
        setDefaultLength(savedLength)
      }

      const gmailKeyResult = settled[keys.length] as
        | PromiseSettledResult<{ has: boolean }>
        | undefined
      const aiKeyResult = settled[keys.length + 1] as
        | PromiseSettledResult<{ has: boolean }>
        | undefined
      if (gmailKeyResult?.status === 'fulfilled') {
        setGmailHasPassword(gmailKeyResult.value.has)
      }
      if (aiKeyResult?.status === 'fulfilled') {
        setAiHasKey(aiKeyResult.value.has)
      }

      try {
        const detected = await invoke('ai:detectOpencode', {})
        if (cancelled) return
        if (detected.detected) {
          setDetectedOpenCode(detected)
          const hasKey =
            aiKeyResult?.status === 'fulfilled' ? aiKeyResult.value.has : false
          if (!hasKey) {
            setAiProvider('opencode')
            setAiBaseUrl(detected.baseUrl)
            if (detected.model) setAiModel(detected.model)
          }
        }
      } catch {
        // Detection is best-effort; manual provider setup still works.
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  async function loadResumes(): Promise<void> {
    try {
      setResumes(await invoke('resumes:list', {}))
    } catch {
      // Resume manager is optional; keep the rest of Settings usable.
    }
  }

  useEffect(() => {
    void loadResumes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function importResume(): Promise<void> {
    setResumeBusyId('import')
    setError(null)
    setNotice(null)
    try {
      await invoke('resumes:import', { makeDefault: false })
      await loadResumes()
      setNotice('Resume imported.')
    } catch (importError) {
      setError(errorMessage(importError))
    } finally {
      setResumeBusyId(null)
    }
  }

  async function setDefaultResume(id: number): Promise<void> {
    setResumeBusyId(`default-${id}`)
    setError(null)
    setNotice(null)
    try {
      await invoke('resumes:setDefault', { id })
      await loadResumes()
      setNotice('Default resume updated. Match scores will recompute.')
    } catch (defaultError) {
      setError(errorMessage(defaultError))
    } finally {
      setResumeBusyId(null)
    }
  }

  async function removeResume(id: number): Promise<void> {
    setResumeBusyId(`remove-${id}`)
    setError(null)
    setNotice(null)
    try {
      await invoke('resumes:remove', { id })
      await loadResumes()
      setNotice('Resume deleted.')
    } catch (removeError) {
      setError(errorMessage(removeError))
    } finally {
      setResumeBusyId(null)
    }
  }

  function applyDetectedOpenCode(): void {
    if (!detectedOpenCode) return
    setAiProvider('opencode')
    setAiBaseUrl(detectedOpenCode.baseUrl)
    if (detectedOpenCode.model) setAiModel(detectedOpenCode.model)
    setNotice('OpenCode selected. Click Save AI settings to keep it.')
  }

  async function saveProfile(): Promise<void> {
    setBusy('profile')
    setError(null)
    setNotice(null)
    if (
      profile.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(profile.email.trim())
    ) {
      setError('Enter a valid email address for your profile.')
      setBusy(null)
      return
    }
    try {
      const saved = await invoke('profile:set', {
        name: profile.name,
        email: profile.email,
        phone: profile.phone,
        links: profile.links,
        headline: profile.headline,
        summary: profile.summary
      })
      setProfile(saved)
      setNotice('Profile saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(null)
    }
  }

  async function testGmail(): Promise<void> {
    setGmailStatus(null)
    setBusy('gmail-test')
    try {
      const result = await invoke('wizard:gmailTest', {
        user: gmailUser.trim(),
        appPassword
      })
      setGmailStatus({
        kind: result.ok ? 'ok' : 'error',
        message: result.ok ? 'Gmail connection works.' : result.message
      })
    } catch (testError) {
      setGmailStatus({ kind: 'error', message: errorMessage(testError) })
    } finally {
      setBusy(null)
    }
  }

  async function saveGmail(): Promise<void> {
    setBusy('gmail-save')
    setError(null)
    setNotice(null)
    if (!gmailUser.trim()) {
      setError('Enter your Gmail address before saving.')
      setBusy(null)
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(gmailUser.trim())) {
      setError('Enter a valid Gmail address.')
      setBusy(null)
      return
    }
    try {
      await invoke('settings:set', { key: 'email.user', value: gmailUser.trim() })
      if (appPassword.trim()) {
        await invoke('secrets:set', {
          key: 'gmail.appPassword',
          value: appPassword
        })
        setGmailHasPassword(true)
        setAppPassword('')
      }
      setNotice('Gmail settings saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(null)
    }
  }

  async function testAi(): Promise<void> {
    setAiStatus(null)
    const model = aiModel.trim()
    if (!model) {
      setAiStatus({ kind: 'error', message: 'Enter a model name first, then test again.' })
      return
    }
    setBusy('ai-test')
    try {
      const result = await invoke('ai:test', { provider: aiProvider, model })
      setAiStatus({
        kind: result.ok ? 'ok' : 'error',
        message: result.message
      })
    } catch (testError) {
      setAiStatus({ kind: 'error', message: errorMessage(testError) })
    } finally {
      setBusy(null)
    }
  }

  async function saveAi(): Promise<void> {
    setBusy('ai-save')
    setError(null)
    setNotice(null)
    try {
      await invoke('settings:set', { key: 'ai.provider', value: aiProvider })
      await invoke('settings:set', { key: 'ai.model', value: aiModel.trim() })
      await invoke('settings:set', { key: 'ai.baseUrl', value: aiBaseUrl.trim() })
      if (aiApiKey.trim()) {
        await invoke('secrets:set', { key: 'ai.apiKey', value: aiApiKey.trim() })
        setAiHasKey(true)
        setAiApiKey('')
      }
      setNotice('AI settings saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(null)
    }
  }

  async function saveEmailPreferences(): Promise<void> {
    setBusy('email-prefs')
    setError(null)
    setNotice(null)
    try {
      await invoke('settings:set', {
        key: 'email.signature',
        value: emailSignature.trim()
      })
      await invoke('settings:set', { key: 'composer.basis', value: defaultBasis })
      await invoke('settings:set', { key: 'composer.tone', value: defaultTone })
      await invoke('settings:set', { key: 'composer.length', value: defaultLength })
      setNotice('Email preferences saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(null)
    }
  }

  async function saveLimits(): Promise<void> {
    setBusy('limits')
    setError(null)
    setNotice(null)
    try {
      await invoke('settings:set', { key: 'email.dailyCap', value: emailCap.trim() || '30' })
      await invoke('settings:set', {
        key: 'followup.days',
        value: followupDays.trim() || '5'
      })
      await invoke('settings:set', { key: 'source.dailyCap', value: sourceCap.trim() || '50' })
      setNotice('Limits saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Your profile, Gmail and AI connections, and safety limits. Everything is stored
          only on this PC.
        </p>
      </div>

      {error && <ErrorNotice message={error} />}
      {notice && <SuccessState message={notice} />}

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">Profile</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm" htmlFor="profile-name">
            <span className={`${labelClass} mb-1`}>Full name</span>
            <input
              id="profile-name"
              type="text"
              value={profile.name}
              onChange={(event) => setProfile({ ...profile, name: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm" htmlFor="profile-email">
            <span className={`${labelClass} mb-1`}>Email</span>
            <input
              id="profile-email"
              type="email"
              value={profile.email}
              onChange={(event) => setProfile({ ...profile, email: event.target.value })}
              className={inputClass}
            />
            {profile.email.trim() &&
              !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(profile.email.trim()) && (
                <span className="mt-1 block text-xs text-amber-800">
                  Enter a valid email address.
                </span>
              )}
          </label>
          <label className="block text-sm" htmlFor="profile-phone">
            <span className={`${labelClass} mb-1`}>Phone</span>
            <input
              id="profile-phone"
              type="tel"
              value={profile.phone}
              onChange={(event) => setProfile({ ...profile, phone: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block text-sm" htmlFor="profile-headline">
            <span className={`${labelClass} mb-1`}>Headline</span>
            <input
              id="profile-headline"
              type="text"
              value={profile.headline}
              onChange={(event) =>
                setProfile({ ...profile, headline: event.target.value })
              }
              placeholder="Fresher frontend developer"
              className={inputClass}
            />
          </label>
        </div>
        <label className="block text-sm" htmlFor="profile-links">
          <span className={`${labelClass} mb-1`}>Links</span>
          <input
            id="profile-links"
            type="text"
            value={profile.links}
            onChange={(event) => setProfile({ ...profile, links: event.target.value })}
            placeholder="GitHub, portfolio, LinkedIn…"
            className={inputClass}
          />
        </label>
        <label className="block text-sm" htmlFor="profile-summary">
          <span className={`${labelClass} mb-1`}>Summary</span>
          <textarea
            id="profile-summary"
            value={profile.summary}
            onChange={(event) => setProfile({ ...profile, summary: event.target.value })}
            rows={3}
            className={inputClass}
          />
        </label>
        <button
          type="button"
          onClick={() => void saveProfile()}
          disabled={busy === 'profile'}
          className={primaryButtonClass}
        >
          {busy === 'profile' ? 'Saving…' : 'Save profile'}
        </button>
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Resumes</h2>
          <button
            type="button"
            onClick={() => void importResume()}
            disabled={resumeBusyId === 'import'}
            className={secondaryButtonClass}
          >
            {resumeBusyId === 'import' ? 'Importing…' : 'Import resume'}
          </button>
        </div>
        {resumes.length === 0 ? (
          <p className="text-sm text-slate-500">
            No resumes yet. Import a text-based PDF, DOCX, TXT, or MD file.
          </p>
        ) : (
          <ul className="space-y-2">
            {resumes.map((resume) => (
              <li
                key={resume.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-ink">
                    {resume.name}
                    {resume.isDefault && (
                      <span className="ml-2 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                        Default
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400">
                    Added {resume.createdAt.slice(0, 10)}
                  </p>
                </div>
                <div className="flex gap-2">
                  {!resume.isDefault && (
                    <button
                      type="button"
                      aria-label={`Set ${resume.name} as default resume`}
                      disabled={resumeBusyId !== null}
                      onClick={() => void setDefaultResume(resume.id)}
                      className={secondaryButtonClass}
                    >
                      Set as default
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${resume.name}`}
                    disabled={resumeBusyId !== null}
                    onClick={() => void removeResume(resume.id)}
                    className={secondaryButtonClass}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">Gmail</h2>
        <p className="text-sm text-slate-500">
          Turn on 2-Step Verification, create an App Password for Mail at
          myaccount.google.com/apppasswords, then test the connection.
        </p>
        <label className="block text-sm" htmlFor="gmail-address">
          <span className={`${labelClass} mb-1`}>Gmail address</span>
          <input
            id="gmail-address"
            type="email"
            value={gmailUser}
            onChange={(event) => setGmailUser(event.target.value)}
            className={inputClass}
          />
          {gmailUser.trim() &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(gmailUser.trim()) && (
              <span className="mt-1 block text-xs text-amber-800">
                Enter a valid Gmail address.
              </span>
            )}
        </label>
        <label className="block text-sm" htmlFor="gmail-app-password">
          <span className={`${labelClass} mb-1`}>App Password</span>
          <input
            id="gmail-app-password"
            type="password"
            value={appPassword}
            onChange={(event) => setAppPassword(event.target.value)}
            placeholder={gmailHasPassword ? 'Saved — enter a new one to replace' : 'abcd efgh ijkl mnop'}
            className={inputClass}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void testGmail()}
            disabled={busy === 'gmail-test' || !gmailUser.trim() || !appPassword}
            className={secondaryButtonClass}
          >
            {busy === 'gmail-test' ? 'Testing…' : 'Test connection'}
          </button>
          <button
            type="button"
            onClick={() => void saveGmail()}
            disabled={busy === 'gmail-save'}
            className={primaryButtonClass}
          >
            {busy === 'gmail-save' ? 'Saving…' : 'Save Gmail'}
          </button>
        </div>
        <StatusLine status={gmailStatus} />
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">AI provider (BYOK)</h2>
        <p className="text-sm text-slate-500">
          Your key stays in Windows Credential Manager and is only sent to the provider
          you pick. Ollama and OpenCode run locally and need no key.
        </p>
        {detectedOpenCode && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-sm text-emerald-900">
              OpenCode detected at {detectedOpenCode.baseUrl}
              {detectedOpenCode.model ? ` (model: ${detectedOpenCode.model})` : ''}.
            </p>
            <button
              type="button"
              onClick={applyDetectedOpenCode}
              className={secondaryButtonClass}
            >
              Use detected OpenCode
            </button>
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm" htmlFor="ai-provider">
            <span className={`${labelClass} mb-1`}>AI provider</span>
            <select
              id="ai-provider"
              value={aiProvider}
              onChange={(event) => setAiProvider(event.target.value as AiProviderId)}
              className={inputClass}
            >
              {AI_PROVIDERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm" htmlFor="ai-model">
            <span className={`${labelClass} mb-1`}>Model</span>
            <input
              id="ai-model"
              type="text"
              value={aiModel}
              onChange={(event) => setAiModel(event.target.value)}
              placeholder="gpt-4o-mini"
              className={inputClass}
            />
          </label>
        </div>
        <label className="block text-sm" htmlFor="ai-api-key">
          <span className={`${labelClass} mb-1`}>AI API key</span>
          <input
            id="ai-api-key"
            type="password"
            value={aiApiKey}
            onChange={(event) => setAiApiKey(event.target.value)}
            placeholder={aiHasKey ? 'Saved — enter a new one to replace' : 'Paste your provider key'}
            className={inputClass}
          />
        </label>
        <label className="block text-sm" htmlFor="ai-base-url">
          <span className={`${labelClass} mb-1`}>Base URL (optional)</span>
          <input
            id="ai-base-url"
            type="text"
            value={aiBaseUrl}
            onChange={(event) => setAiBaseUrl(event.target.value)}
            placeholder="Custom endpoint, e.g. Ollama"
            className={inputClass}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void testAi()}
            disabled={busy === 'ai-test'}
            className={secondaryButtonClass}
          >
            {busy === 'ai-test' ? 'Testing…' : 'Test AI connection'}
          </button>
          <button
            type="button"
            onClick={() => void saveAi()}
            disabled={busy === 'ai-save'}
            className={primaryButtonClass}
          >
            {busy === 'ai-save' ? 'Saving…' : 'Save AI settings'}
          </button>
        </div>
        <StatusLine status={aiStatus} />
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">Email preferences</h2>
        <p className="text-sm text-slate-500">
          Your signature is appended to generated drafts in the composer (you can still
          edit it out before sending).
        </p>
        <label className="block text-sm" htmlFor="email-signature">
          <span className={`${labelClass} mb-1`}>Email signature</span>
          <textarea
            id="email-signature"
            value={emailSignature}
            onChange={(event) => setEmailSignature(event.target.value)}
            rows={3}
            placeholder={'Best regards,\nYour Name\nCity | phone'}
            className={inputClass}
          />
        </label>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="block text-sm" htmlFor="default-basis">
            <span className={`${labelClass} mb-1`}>Default basis</span>
            <select
              id="default-basis"
              value={defaultBasis}
              onChange={(event) =>
                setDefaultBasis(event.target.value as 'jd' | 'resume' | 'hybrid')
              }
              className={inputClass}
            >
              <option value="jd">JD match</option>
              <option value="resume">Resume highlight</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </label>
          <label className="block text-sm" htmlFor="default-tone">
            <span className={`${labelClass} mb-1`}>Default tone</span>
            <select
              id="default-tone"
              value={defaultTone}
              onChange={(event) =>
                setDefaultTone(event.target.value as 'formal' | 'friendly')
              }
              className={inputClass}
            >
              <option value="formal">Formal</option>
              <option value="friendly">Friendly</option>
            </select>
          </label>
          <label className="block text-sm" htmlFor="default-length">
            <span className={`${labelClass} mb-1`}>Default length</span>
            <select
              id="default-length"
              value={defaultLength}
              onChange={(event) =>
                setDefaultLength(event.target.value as 'short' | 'standard')
              }
              className={inputClass}
            >
              <option value="short">Short</option>
              <option value="standard">Standard</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          onClick={() => void saveEmailPreferences()}
          disabled={busy === 'email-prefs'}
          className={primaryButtonClass}
        >
          {busy === 'email-prefs' ? 'Saving…' : 'Save email preferences'}
        </button>
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">Limits</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="block text-sm" htmlFor="email-cap">
            <span className={`${labelClass} mb-1`}>Daily email cap</span>
            <input
              id="email-cap"
              type="number"
              min={1}
              max={50}
              value={emailCap}
              onChange={(event) => setEmailCap(event.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-400">Default 30, max 50.</span>
          </label>
          <label className="block text-sm" htmlFor="followup-days">
            <span className={`${labelClass} mb-1`}>Follow-up after (days)</span>
            <input
              id="followup-days"
              type="number"
              min={0}
              value={followupDays}
              onChange={(event) => setFollowupDays(event.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-400">Default 5 days.</span>
          </label>
          <label className="block text-sm" htmlFor="source-cap">
            <span className={`${labelClass} mb-1`}>Source daily cap</span>
            <input
              id="source-cap"
              type="number"
              min={1}
              value={sourceCap}
              onChange={(event) => setSourceCap(event.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-400">Per source, default 50.</span>
          </label>
        </div>
        <button
          type="button"
          onClick={() => void saveLimits()}
          disabled={busy === 'limits'}
          className={primaryButtonClass}
        >
          {busy === 'limits' ? 'Saving…' : 'Save limits'}
        </button>
      </div>
    </section>
  )
}
