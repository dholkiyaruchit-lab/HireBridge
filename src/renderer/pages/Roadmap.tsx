import { useEffect, useState } from 'react'
import type { Job, Resume, Roadmap as RoadmapData } from '../../shared/ipc'
import { invoke } from '../lib/ipc'
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
  OfflineBanner
} from '../components/StateViews'

type Mode = 'paste' | 'job' | 'role'

interface StoredRoadmap {
  key: string
  title: string
  stages: RoadmapData['stages']
  checked: string[]
}

const SETTINGS_KEY = 'roadmap.state.v1'

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'
const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-50'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function topicId(stageIndex: number, topicIndex: number, skill: string): string {
  return `${stageIndex}:${topicIndex}:${skill}`
}

function parseStoredRoadmap(raw: string | null): StoredRoadmap | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as StoredRoadmap
    if (
      typeof parsed.key !== 'string' ||
      typeof parsed.title !== 'string' ||
      !Array.isArray(parsed.stages) ||
      !Array.isArray(parsed.checked)
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export default function Roadmap(): React.JSX.Element {
  const [resumes, setResumes] = useState<Resume[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<Mode>('paste')
  const [jdText, setJdText] = useState('')
  const [roleTitle, setRoleTitle] = useState('')
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null)
  const [selectedResumeId, setSelectedResumeId] = useState<number | null>(null)
  const [aiEnabled, setAiEnabled] = useState(false)
  const [opencodeDetected, setOpencodeDetected] = useState(false)
  const [roadmap, setRoadmap] = useState<RoadmapData | null>(null)
  const [roadmapKey, setRoadmapKey] = useState('')
  const [checkedIds, setCheckedIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      const [
        resumesResult,
        jobsResult,
        providerResult,
        keyResult,
        storedResult,
        detectResult
      ] = await Promise.allSettled([
        invoke('resumes:list', {}),
        invoke('jobs:query', {}),
        invoke('settings:get', { key: 'ai.provider' }),
        invoke('secrets:has', { key: 'ai.apiKey' }),
        invoke('settings:get', { key: SETTINGS_KEY }),
        invoke('ai:detectOpencode', {})
      ])
      if (cancelled) return

      if (resumesResult.status === 'fulfilled') {
        setResumes(resumesResult.value)
        const defaultResume =
          resumesResult.value.find((resume) => resume.isDefault) ??
          resumesResult.value[0]
        setSelectedResumeId(defaultResume ? defaultResume.id : null)
      }
      if (jobsResult.status === 'fulfilled') {
        setJobs(jobsResult.value)
        setSelectedJobId(jobsResult.value[0]?.id ?? null)
      }
      const provider =
        providerResult.status === 'fulfilled' ? providerResult.value.value : null
      const hasKey = keyResult.status === 'fulfilled' ? keyResult.value.has : false
      const detected =
        detectResult.status === 'fulfilled' && detectResult.value.detected
      if (detected) setOpencodeDetected(true)
      setAiEnabled(provider === 'ollama' || provider === 'opencode' || hasKey || detected)

      if (storedResult.status === 'fulfilled') {
        const stored = parseStoredRoadmap(storedResult.value.value)
        if (stored) {
          setRoadmap({ title: stored.title, stages: stored.stages })
          setRoadmapKey(stored.key)
          setCheckedIds(stored.checked)
        }
      }
      setReady(true)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const allTopicIds = roadmap
    ? roadmap.stages.flatMap((stage, stageIndex) =>
        stage.topics.map((topic, topicIndex) =>
          topicId(stageIndex, topicIndex, topic.skill)
        )
      )
    : []
  const doneCount = allTopicIds.filter((id) => checkedIds.includes(id)).length
  const totalCount = allTopicIds.length
  const percent = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100)

  async function persist(nextChecked: string[]): Promise<void> {
    if (!roadmap) return
    try {
      const stored: StoredRoadmap = {
        key: roadmapKey,
        title: roadmap.title,
        stages: roadmap.stages,
        checked: nextChecked
      }
      await invoke('settings:set', {
        key: SETTINGS_KEY,
        value: JSON.stringify(stored)
      })
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  function toggleTopic(id: string, checked: boolean): void {
    const next = checked
      ? [...new Set([...checkedIds, id])]
      : checkedIds.filter((entry) => entry !== id)
    setCheckedIds(next)
    void persist(next)
  }

  async function generate(): Promise<void> {
    setError(null)
    if (mode === 'paste' && !jdText.trim()) {
      setError('Paste a job description first, then generate your roadmap.')
      return
    }
    if (mode === 'job' && selectedJobId === null) {
      setError('Choose a saved job first, then generate your roadmap.')
      return
    }
    if (mode === 'role' && !roleTitle.trim()) {
      setError('Enter a target role first, then generate your roadmap.')
      return
    }

    const key =
      mode === 'job'
        ? `job:${selectedJobId}`
        : mode === 'role'
          ? `role:${roleTitle.trim().toLowerCase()}`
          : `paste:${jdText.trim().slice(0, 80)}`

    setBusy(true)
    try {
      const next = await invoke('ai:roadmap', {
        ...(mode === 'paste' ? { jdText: jdText.trim() } : {}),
        ...(mode === 'role' ? { jobTitle: roleTitle.trim() } : {}),
        ...(mode === 'job' && selectedJobId !== null ? { jobId: selectedJobId } : {}),
        ...(selectedResumeId !== null ? { resumeId: selectedResumeId } : {})
      })
      setRoadmap(next)
      setRoadmapKey(key)
      setCheckedIds((current) => {
        if (key !== roadmapKey) return []
        const validIds = next.stages.flatMap((stage, stageIndex) =>
          stage.topics.map((topic, topicIndex) =>
            topicId(stageIndex, topicIndex, topic.skill)
          )
        )
        return current.filter((id) => validIds.includes(id))
      })
    } catch (generateError) {
      setError(errorMessage(generateError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Roadmap</h1>
        <p className="mt-1 text-sm text-slate-500">
          A step-by-step path like roadmap.sh, tailored to your target job and resume
          gaps. Tick topics off as you finish them — progress is saved on this PC.
        </p>
      </div>

      <div className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-card">
        <fieldset>
          <legend className="text-xs font-medium text-slate-600">Target job</legend>
          <div className="mt-2 flex flex-wrap gap-5 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="roadmap-mode"
                checked={mode === 'paste'}
                onChange={() => setMode('paste')}
                className="accent-[#0f766e]"
              />
              Paste a JD
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="roadmap-mode"
                checked={mode === 'job'}
                onChange={() => setMode('job')}
                className="accent-[#0f766e]"
              />
              Use a saved job
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="roadmap-mode"
                checked={mode === 'role'}
                onChange={() => setMode('role')}
                className="accent-[#0f766e]"
              />
              Role goal (no JD)
            </label>
          </div>
        </fieldset>

        {mode === 'paste' ? (
          <label className="block text-sm" htmlFor="roadmap-jd">
            <span className={`${labelClass} mb-1`}>Job description</span>
            <textarea
              id="roadmap-jd"
              value={jdText}
              onChange={(event) => setJdText(event.target.value)}
              rows={6}
              placeholder="Paste the job description you are preparing for…"
              className={inputClass}
            />
          </label>
        ) : mode === 'role' ? (
          <label className="block text-sm" htmlFor="roadmap-role">
            <span className={`${labelClass} mb-1`}>Target role</span>
            <input
              id="roadmap-role"
              type="text"
              value={roleTitle}
              onChange={(event) => setRoleTitle(event.target.value)}
              placeholder="e.g. Frontend Developer, Backend Developer, Data Analyst"
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-400">
              No job description needed — the roadmap is built from this role and your
              resume gaps.
            </span>
          </label>
        ) : (
          <label className="block text-sm" htmlFor="roadmap-job">
            <span className={`${labelClass} mb-1`}>Saved job</span>
            <select
              id="roadmap-job"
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

        {resumes.length > 0 && (
          <label className="block text-sm" htmlFor="roadmap-resume">
            <span className={`${labelClass} mb-1`}>Resume</span>
            <select
              id="roadmap-resume"
              value={selectedResumeId === null ? '' : String(selectedResumeId)}
              onChange={(event) => setSelectedResumeId(Number(event.target.value))}
              className="w-64 rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25"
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

        {error && <ErrorNotice message={error} onRetry={() => void generate()} />}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void generate()}
            disabled={!aiEnabled || busy}
            className={primaryButtonClass}
          >
            {busy ? 'Generating…' : 'Generate roadmap'}
          </button>
          {!aiEnabled && ready && (
            <p className="text-sm text-slate-500">
              Add an AI key (or a local provider like Ollama/OpenCode) in Settings to
              generate a roadmap.
            </p>
          )}
          {aiEnabled && opencodeDetected && (
            <p className="text-sm text-emerald-700">
              OpenCode detected locally — generation will use it.
            </p>
          )}
        </div>
      </div>

      <OfflineBanner />

      {busy && <LoadingState label="Generating your roadmap…" />}

      {!roadmap && !busy && (
        <EmptyState
          title="No roadmap yet"
          description="Choose a role goal or paste a job description above, then generate your roadmap."
        />
      )}

      {roadmap && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-line bg-white p-6 shadow-card">
            <h2 className="text-lg font-semibold text-ink">{roadmap.title}</h2>
            <p role="status" className="mt-2 text-sm text-slate-600 tabular-nums">
              {doneCount}/{totalCount} topics done ({percent}%)
            </p>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-surface"
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Roadmap progress"
            >
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          {roadmap.stages.map((stage, stageIndex) => (
            <div
              key={`${stage.name}-${stageIndex}`}
              className="rounded-2xl border border-line border-l-4 border-l-accent bg-white p-6 shadow-card"
            >
              <h3 className="text-base font-semibold text-ink">
                Stage {stageIndex + 1}: {stage.name}
              </h3>
              <ul className="mt-3 space-y-3">
                {stage.topics.map((topic, topicIndex) => {
                  const id = topicId(stageIndex, topicIndex, topic.skill)
                  return (
                    <li key={id}>
                      <label className="flex items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={checkedIds.includes(id)}
                          onChange={(event) => toggleTopic(id, event.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#0f766e]"
                        />
                        <span>
                          <span className="font-medium text-ink">{topic.skill}</span>
                          <span className="block text-slate-600">{topic.action}</span>
                          {topic.practice && (
                            <span className="block text-xs text-slate-500">
                              Practice: {topic.practice}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
