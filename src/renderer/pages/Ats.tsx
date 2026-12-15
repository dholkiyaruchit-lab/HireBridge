import { useEffect, useState } from 'react'
import type { AtsResult, Job, LearningStep, Resume } from '../../shared/ipc'
import { invoke } from '../lib/ipc'
import AtsScore from '../components/AtsScore'
import ProjectIdeas from '../components/ProjectIdeas'
import { ErrorNotice, LoadingState, OfflineBanner } from '../components/StateViews'

type AtsProfileId = AtsResult['profile']
type Mode = 'paste' | 'job'

const PROFILE_OPTIONS: Array<{ value: AtsProfileId; label: string }> = [
  { value: 'generic', label: 'Generic ATS' },
  { value: 'greenhouse', label: 'Greenhouse' },
  { value: 'lever', label: 'Lever' },
  { value: 'ashby', label: 'Ashby' },
  { value: 'workday', label: 'Workday' },
  { value: 'taleo', label: 'Taleo' },
  { value: 'icims', label: 'iCIMS' },
  { value: 'smartrecruiters', label: 'SmartRecruiters' },
  { value: 'bamboohr', label: 'BambooHR' }
]

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'
const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-60'
const secondaryButtonClass =
  'rounded-md border border-line px-4 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-60'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function Ats(): React.JSX.Element {
  const [resumes, setResumes] = useState<Resume[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<Mode>('paste')
  const [jdText, setJdText] = useState('')
  const [selectedResumeId, setSelectedResumeId] = useState<number | null>(null)
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null)
  const [profileOverride, setProfileOverride] = useState<'' | AtsProfileId>('')
  const [result, setResult] = useState<AtsResult | null>(null)
  const [compareEnabled, setCompareEnabled] = useState(false)
  const [compareResumeId, setCompareResumeId] = useState<number | null>(null)
  const [compareResults, setCompareResults] = useState<AtsResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aiProvider, setAiProvider] = useState('')
  const [hasAiKey, setHasAiKey] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [aiPlan, setAiPlan] = useState<LearningStep[] | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [opencodeDetected, setOpencodeDetected] = useState(false)

  const aiEnabled =
    aiProvider === 'ollama' || aiProvider === 'opencode' || hasAiKey || opencodeDetected

  useEffect(() => {
    let cancelled = false

    async function load(): Promise<void> {
      const [resumesResult, jobsResult, providerResult, keyResult, detectResult] =
        await Promise.allSettled([
          invoke('resumes:list', {}),
          invoke('jobs:query', {}),
          invoke('settings:get', { key: 'ai.provider' }),
          invoke('secrets:has', { key: 'ai.apiKey' }),
          invoke('ai:detectOpencode', {})
        ])
      if (cancelled) return

      if (resumesResult.status === 'fulfilled') {
        setResumes(resumesResult.value)
        const defaultResume =
          resumesResult.value.find((resume) => resume.isDefault) ?? resumesResult.value[0]
        setSelectedResumeId(defaultResume ? defaultResume.id : null)
      }
      if (jobsResult.status === 'fulfilled') {
        setJobs(jobsResult.value)
        setSelectedJobId(jobsResult.value[0]?.id ?? null)
      }
      if (providerResult.status === 'fulfilled') {
        setAiProvider(providerResult.value.value ?? '')
      }
      if (keyResult.status === 'fulfilled') {
        setHasAiKey(keyResult.value.has)
      }
      if (detectResult.status === 'fulfilled' && detectResult.value.detected) {
        setOpencodeDetected(true)
      }
      setReady(true)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  async function importResume(): Promise<void> {
    setImporting(true)
    setError(null)
    try {
      const resume = await invoke('resumes:import', { makeDefault: true })
      const list = await invoke('resumes:list', {})
      setResumes(list.length > 0 ? list : [resume])
      setSelectedResumeId(resume.id)
    } catch (importError) {
      setError(errorMessage(importError))
    } finally {
      setImporting(false)
    }
  }

  async function generateAiPlan(): Promise<void> {
    if (!result || !aiEnabled) return
    setAiBusy(true)
    setError(null)
    setAiNotice(null)
    try {
      const plan = await invoke('ai:learningPlan', {
        ...(mode === 'paste' && jdText.trim() ? { jdText: jdText.trim() } : {}),
        ...(mode === 'job' && selectedJobId !== null ? { jobId: selectedJobId } : {}),
        ...(selectedResumeId !== null ? { resumeId: selectedResumeId } : {}),
        missingKeywords: result.missingKeywords
      })
      setAiPlan(plan.steps)
    } catch (planError) {
      setError(errorMessage(planError))
    } finally {
      setAiBusy(false)
    }
  }

  async function analyze(): Promise<void> {
    setError(null)
    setAiNotice(null)
    setAiPlan(null)
    const profile = profileOverride || undefined

    if (mode === 'paste' && !jdText.trim()) {
      setError('Paste a job description first, then analyze your resume against it.')
      return
    }
    if (mode === 'job' && selectedJobId === null) {
      setError('Choose a saved job first, then analyze your resume against it.')
      return
    }

    setBusy(true)
    try {
      async function scoreFor(resumeId: number | null): Promise<AtsResult> {
        const rid = resumeId ?? undefined
        return mode === 'paste'
          ? invoke('ats:scoreResume', {
              jdText: jdText.trim(),
              ...(rid !== undefined ? { resumeId: rid } : {}),
              ...(profile ? { profile } : {})
            })
          : invoke('ats:reportForJob', {
              jobId: selectedJobId!,
              ...(rid !== undefined ? { resumeId: rid } : {}),
              ...(profile ? { profile } : {})
            })
      }

      if (
        compareEnabled &&
        selectedResumeId !== null &&
        compareResumeId !== null &&
        compareResumeId !== selectedResumeId
      ) {
        const compared = [
          await scoreFor(selectedResumeId),
          await scoreFor(compareResumeId)
        ]
        setCompareResults(compared)
        setResult(null)
      } else {
        const next = await scoreFor(selectedResumeId)
        setResult(next)
        setCompareResults(null)
      }
    } catch (analyzeError) {
      setError(errorMessage(analyzeError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">ATS check</h1>
        <p className="mt-1 text-sm text-slate-500">
          Deterministic, offline scoring. The detected company profile tunes the format rules
          for that application system.
        </p>
      </div>

      {ready && resumes.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6">
          <h2 className="text-base font-semibold text-ink">
            Add a resume to get matched scores
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Add a resume to see match scores for every job. You can still paste a job
            description below for a JD-only check.
          </p>
          <button
            type="button"
            onClick={() => void importResume()}
            disabled={importing}
            className={`${primaryButtonClass} mt-4`}
          >
            {importing ? 'Adding…' : 'Add a resume'}
          </button>
        </div>
      )}

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <fieldset>
          <legend className="text-xs font-medium text-slate-600">
            Job description source
          </legend>
          <div className="mt-2 flex flex-wrap gap-5 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="ats-mode"
                checked={mode === 'paste'}
                onChange={() => setMode('paste')}
                className="accent-[#0f766e]"
              />
              Paste a JD
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="ats-mode"
                checked={mode === 'job'}
                onChange={() => setMode('job')}
                className="accent-[#0f766e]"
              />
              Use a saved job
            </label>
          </div>
        </fieldset>

        {mode === 'paste' ? (
          <label className="block text-sm" htmlFor="jd-text">
            <span className={`${labelClass} mb-1`}>Job description</span>
            <textarea
              id="jd-text"
              value={jdText}
              onChange={(event) => setJdText(event.target.value)}
              rows={7}
              placeholder="Paste the job description here…"
              className={inputClass}
            />
          </label>
        ) : (
          <label className="block text-sm" htmlFor="saved-job">
            <span className={`${labelClass} mb-1`}>Saved job</span>
            <select
              id="saved-job"
              value={selectedJobId === null ? '' : String(selectedJobId)}
              onChange={(event) => setSelectedJobId(Number(event.target.value))}
              className={inputClass}
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title} — {job.company}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {resumes.length > 0 && (
            <label className="block text-sm" htmlFor="ats-resume">
              <span className={`${labelClass} mb-1`}>Resume</span>
              <select
                id="ats-resume"
                value={selectedResumeId === null ? '' : String(selectedResumeId)}
                onChange={(event) => setSelectedResumeId(Number(event.target.value))}
                className={inputClass}
              >
                {resumes.map((resume) => (
                  <option key={resume.id} value={resume.id}>
                    {resume.name}
                    {resume.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-sm" htmlFor="ats-profile">
            <span className={`${labelClass} mb-1`}>ATS profile</span>
            <select
              id="ats-profile"
              value={profileOverride}
              onChange={(event) =>
                setProfileOverride(event.target.value as '' | AtsProfileId)
              }
              className={inputClass}
            >
              <option value="">Auto-detect from the job link</option>
              {PROFILE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {resumes.length > 1 && (
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={compareEnabled}
                onChange={(event) => {
                  const enabled = event.target.checked
                  setCompareEnabled(enabled)
                  if (enabled) {
                    const other = resumes.find(
                      (resume) => resume.id !== selectedResumeId
                    )
                    setCompareResumeId(other ? other.id : null)
                  }
                }}
                className="h-4 w-4 accent-[#0f766e]"
              />
              Compare two resumes
            </label>
            {compareEnabled && (
              <label className="block text-sm" htmlFor="ats-compare-resume">
                <span className={`${labelClass} mb-1`}>Compare with</span>
                <select
                  id="ats-compare-resume"
                  value={compareResumeId === null ? '' : String(compareResumeId)}
                  onChange={(event) =>
                    setCompareResumeId(
                      event.target.value ? Number(event.target.value) : null
                    )
                  }
                  className="w-56 rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25"
                >
                  {resumes
                    .filter((resume) => resume.id !== selectedResumeId)
                    .map((resume) => (
                      <option key={resume.id} value={resume.id}>
                        {resume.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
        )}

        {error && <ErrorNotice message={error} />}

        <button
          type="button"
          onClick={() => void analyze()}
          disabled={busy}
          className={primaryButtonClass}
        >
          {busy ? 'Analyzing…' : 'Analyze resume'}
        </button>
      </div>

      <OfflineBanner />

      {busy && <LoadingState label="Analyzing resume…" />}

      {compareResults && (
        <div className="grid gap-5 md:grid-cols-2">
          {compareResults.map((compareResult, index) => {
            const maxScore = Math.max(...compareResults.map((entry) => entry.score))
            const isWinner =
              compareResult.score === maxScore &&
              compareResults.filter((entry) => entry.score === maxScore).length === 1
            return (
              <div key={index}>
                <AtsScore result={compareResult} />
                {isWinner && (
                  <p className="mt-2 text-sm font-semibold text-emerald-700">
                    Higher match
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}

      {result && (
        <>
          <AtsScore result={result} />
          <div className="rounded-2xl border border-line bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!aiEnabled || aiBusy}
                onClick={() => void generateAiPlan()}
                className={
                  aiEnabled ? secondaryButtonClass : `${secondaryButtonClass} opacity-60`
                }
              >
                {aiBusy ? 'Generating plan…' : 'AI suggestions'}
              </button>
              {!aiEnabled && (
                <p className="text-sm text-slate-500">
                  Add an AI key in Settings to unlock AI suggestions. The deterministic
                  score works offline without a key.
                </p>
              )}
              {aiEnabled && opencodeDetected && (
                <p className="text-sm text-emerald-700">
                  OpenCode detected locally — AI suggestions will use it.
                </p>
              )}
            </div>
            {aiNotice && (
              <p role="status" className="mt-3 text-sm text-slate-600">
                {aiNotice}
              </p>
            )}
            {aiPlan && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-ink">
                  AI learning plan for your missing keywords
                </h3>
                <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                  {aiPlan.map((step, index) => (
                    <li key={`${step.skill}-${index}`}>
                      <span className="font-medium text-ink">{step.skill}:</span>{' '}
                      {step.action}
                      {step.practice && (
                        <span className="block text-xs text-slate-500">
                          Practice: {step.practice}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-slate-400">
                  AI suggestions are optional extras. They never change the deterministic
                  score above.
                </p>
              </div>
            )}
          </div>
          {mode === 'job' && selectedJobId !== null && (
            <ProjectIdeas jobId={selectedJobId} />
          )}
        </>
      )}
    </section>
  )
}
