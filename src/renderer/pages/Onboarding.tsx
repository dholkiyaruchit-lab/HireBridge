import { useEffect, useState } from 'react'
import StepHeader from '../components/StepHeader'
import { invoke } from '../lib/ipc'
import {
  DONE_STEP,
  WIZARD_STEP_KEYS,
  useWizardStore,
  type WizardStepKey
} from '../stores/wizard'

type GmailStatus =
  | { kind: 'idle' }
  | { kind: 'ok'; message: string }
  | { kind: 'error'; message: string }

const PROVIDERS = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic (Claude)' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'ollama', label: 'Ollama (local, no key)' },
  { value: 'nvidia', label: 'NVIDIA NIM' },
  { value: 'opencode', label: 'OpenCode (local server)' }
] as const

const STEP_COPY: Record<WizardStepKey, { title: string; description: string }> = {
  resume: {
    title: 'Add your resume',
    description:
      'We use it to rank jobs by match and pre-fill application emails. The file is read on this PC and never uploaded.'
  },
  ai: {
    title: 'Add an AI key',
    description:
      'Optional. A key lets HireBridge write tailored application emails and suggest projects. Bring your own key — there is no shared server.'
  },
  gmail: {
    title: 'Connect Gmail',
    description:
      'Sending uses Gmail SMTP with a Google App Password. Your password is stored in Windows Credential Manager, not in a file.'
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function Onboarding({
  onFinish
}: {
  onFinish?: () => void
}): React.JSX.Element {
  const step = useWizardStore((state) => state.step)
  const ready = useWizardStore((state) => state.ready)
  const completedSteps = useWizardStore((state) => state.completedSteps)
  const load = useWizardStore((state) => state.load)
  const goTo = useWizardStore((state) => state.goTo)
  const completeStep = useWizardStore((state) => state.completeStep)
  const finish = useWizardStore((state) => state.finish)

  const [busy, setBusy] = useState('')
  const [error, setError] = useState<string | null>(null)

  const [resumeName, setResumeName] = useState<string | null>(null)

  const [provider, setProvider] = useState<string>('openai')
  const [model, setModel] = useState('gpt-4o-mini')
  const [apiKey, setApiKey] = useState('')

  const [gmailUser, setGmailUser] = useState('')
  const [appPassword, setAppPassword] = useState('')
  const [gmailStatus, setGmailStatus] = useState<GmailStatus>({ kind: 'idle' })

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (step === DONE_STEP) void finish()
  }, [step, finish])

  if (!ready) {
    return (
      <div className="grid h-full place-items-center bg-surface text-sm text-slate-500">
        Loading setup…
      </div>
    )
  }

  async function importResume(): Promise<void> {
    setBusy('resume')
    setError(null)
    try {
      const resume = await invoke('resumes:import', { makeDefault: true })
      setResumeName(resume.name)
    } catch (importError) {
      const message = errorMessage(importError)
      if (!/no resume file selected/i.test(message)) setError(message)
    } finally {
      setBusy('')
    }
  }

  async function saveAi(): Promise<void> {
    setBusy('ai')
    setError(null)
    try {
      if (provider !== 'ollama' && apiKey.trim()) {
        await invoke('secrets:set', { key: 'ai.apiKey', value: apiKey.trim() })
      }
      await invoke('settings:set', { key: 'ai.provider', value: provider })
      await invoke('settings:set', { key: 'ai.model', value: model.trim() })
      completeStep('ai')
      goTo(2)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy('')
    }
  }

  async function testGmail(): Promise<void> {
    setBusy('gmail-test')
    setError(null)
    setGmailStatus({ kind: 'idle' })
    try {
      const result = await invoke('wizard:gmailTest', {
        user: gmailUser.trim(),
        appPassword
      })
      setGmailStatus(
        result.ok
          ? { kind: 'ok', message: result.message }
          : { kind: 'error', message: result.message }
      )
    } catch (testError) {
      setGmailStatus({ kind: 'error', message: errorMessage(testError) })
    } finally {
      setBusy('')
    }
  }

  async function saveGmail(): Promise<void> {
    setBusy('gmail-save')
    setError(null)
    try {
      await invoke('secrets:set', { key: 'gmail.appPassword', value: appPassword })
      await invoke('settings:set', { key: 'email.user', value: gmailUser.trim() })
      completeStep('gmail')
      goTo(DONE_STEP)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy('')
    }
  }

  function skipCurrent(key: WizardStepKey): void {
    setError(null)
    goTo(WIZARD_STEP_KEYS.indexOf(key) + 1)
  }

  const currentKey = WIZARD_STEP_KEYS[step]

  return (
    <div className="flex h-full justify-center overflow-auto bg-surface px-6 py-10">
      <div className="w-full max-w-2xl self-start rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-accent text-sm font-semibold text-white">
            O
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">HireBridge</div>
            <div className="text-xs text-slate-500">Set up in under two minutes</div>
          </div>
        </div>

        {currentKey ? (
          <>
            <StepHeader
              step={step}
              total={WIZARD_STEP_KEYS.length}
              title={STEP_COPY[currentKey].title}
              description={STEP_COPY[currentKey].description}
            />

            {currentKey === 'resume' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-dashed border-slate-300 bg-surface p-6 text-center">
                  <p className="text-sm font-medium">PDF, DOCX, TXT or MD</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Text-based files work best. Scanned PDFs cannot be read.
                  </p>
                  <button
                    type="button"
                    onClick={() => void importResume()}
                    disabled={busy === 'resume'}
                    className="mt-4 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                  >
                    {busy === 'resume' ? 'Importing…' : 'Choose resume file…'}
                  </button>
                  {resumeName && (
                    <p className="mt-3 text-sm text-emerald-700" role="status">
                      Added {resumeName} as your default resume.
                    </p>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-slate-500">
                  You can add more resumes later and switch the default in Settings.
                </p>
              </div>
            )}

            {currentKey === 'ai' && (
              <div className="space-y-4">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">AI provider</span>
                  <select
                    value={provider}
                    onChange={(event) => setProvider(event.target.value)}
                    className="w-full rounded-md border border-line px-3 py-2"
                  >
                    {PROVIDERS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Model</span>
                  <input
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    className="w-full rounded-md border border-line px-3 py-2"
                  />
                </label>

                {provider !== 'ollama' && (
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium">API key</span>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(event) => setApiKey(event.target.value)}
                      placeholder="Paste your provider key"
                      className="w-full rounded-md border border-line px-3 py-2"
                    />
                    <span className="mt-1 block text-xs text-slate-500">
                      Stored in Windows Credential Manager. Never sent anywhere except your
                      chosen provider.
                    </span>
                  </label>
                )}

                {provider === 'ollama' && (
                  <p className="rounded-md bg-surface p-3 text-xs text-slate-600">
                    Ollama runs models on your PC at http://localhost:11434. Start Ollama
                    before writing emails.
                  </p>
                )}
              </div>
            )}

            {currentKey === 'gmail' && (
              <div className="space-y-4">
                <ol className="list-decimal space-y-1.5 rounded-lg bg-surface p-4 pl-8 text-sm text-slate-600">
                  <li>Turn on 2-Step Verification for your Google account.</li>
                  <li>
                    Open myaccount.google.com/apppasswords and create an app password for
                    Mail.
                  </li>
                  <li>Paste the 16-character password below, then test the connection.</li>
                </ol>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Gmail address</span>
                  <input
                    type="email"
                    value={gmailUser}
                    onChange={(event) => setGmailUser(event.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full rounded-md border border-line px-3 py-2"
                  />
                </label>

                <label className="block text-sm">
                  <span className="mb-1 block font-medium">App password</span>
                  <input
                    type="password"
                    value={appPassword}
                    onChange={(event) => setAppPassword(event.target.value)}
                    placeholder="abcd efgh ijkl mnop"
                    className="w-full rounded-md border border-line px-3 py-2"
                  />
                </label>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void testGmail()}
                    disabled={
                      busy === 'gmail-test' ||
                      gmailUser.trim().length === 0 ||
                      appPassword.trim().length === 0
                    }
                    className="rounded-md border border-line px-4 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    {busy === 'gmail-test'
                      ? 'Testing…'
                      : gmailStatus.kind === 'error'
                        ? 'Try again'
                        : 'Test connection'}
                  </button>
                  {gmailStatus.kind === 'ok' && (
                    <span className="text-xs text-emerald-700">Ready to send.</span>
                  )}
                </div>

                {gmailStatus.kind === 'error' && (
                  <p
                    role="alert"
                    className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
                  >
                    {gmailStatus.message}
                  </p>
                )}
                {gmailStatus.kind === 'ok' && (
                  <p
                    role="status"
                    className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
                  >
                    {gmailStatus.message}
                  </p>
                )}
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
              >
                {error}
              </p>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-line pt-5">
              <div>
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => goTo(step - 1)}
                    className="text-sm text-slate-500 hover:text-ink"
                  >
                    Back
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3">
                {currentKey === 'resume' && (
                  <button
                    type="button"
                    onClick={() => skipCurrent('resume')}
                    className="text-sm text-slate-500 hover:text-ink"
                  >
                    Skip for now
                  </button>
                )}

                {currentKey === 'resume' && resumeName && (
                  <button
                    type="button"
                    onClick={() => {
                      completeStep('resume')
                      goTo(1)
                    }}
                    className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white"
                  >
                    Next
                  </button>
                )}

                {currentKey === 'ai' && (
                  <>
                    <button
                      type="button"
                      onClick={() => skipCurrent('ai')}
                      className="text-sm text-slate-500 hover:text-ink"
                    >
                      Skip for now
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveAi()}
                      disabled={busy === 'ai'}
                      className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                    >
                      {busy === 'ai' ? 'Saving…' : 'Save and continue'}
                    </button>
                  </>
                )}

                {currentKey === 'gmail' && (
                  <>
                    <button
                      type="button"
                      onClick={() => skipCurrent('gmail')}
                      className="text-sm text-slate-500 hover:text-ink"
                    >
                      Skip for now
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveGmail()}
                      disabled={busy === 'gmail-save' || gmailStatus.kind !== 'ok'}
                      className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                    >
                      {busy === 'gmail-save' ? 'Saving…' : 'Continue'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          <section>
            <StepHeader
              step={DONE_STEP - 1}
              total={WIZARD_STEP_KEYS.length}
              title="Setup checklist"
              description="You can change any of this later in Settings. Nothing is blocking you."
            />

            <ul className="space-y-2">
              {[
                { key: 'resume' as const, label: 'Resume imported' },
                { key: 'ai' as const, label: 'AI key added' },
                { key: 'gmail' as const, label: 'Gmail connected' }
              ].map((item) => {
                const done = completedSteps.includes(item.key)
                return (
                  <li
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-line px-4 py-3 text-sm"
                  >
                    <span>{item.label}</span>
                    <span
                      className={done ? 'text-emerald-700' : 'text-slate-400'}
                    >
                      {done ? 'Done' : 'Skipped — add later in Settings'}
                    </span>
                  </li>
                )
              })}
            </ul>

            <div className="mt-6 flex justify-end border-t border-line pt-5">
              <button
                type="button"
                onClick={() => onFinish?.()}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white"
              >
                Open Jobs
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
