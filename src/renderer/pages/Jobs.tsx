import { useEffect, useRef, useState } from 'react'
import type { Job } from '../../shared/ipc'

type JobType = Job['jobType']
import { downloadCsv, jobsToCsv } from '../lib/csv'
import JobCard from '../components/JobCard'
import {
  EmptyState,
  ErrorState,
  NoResultsState,
  OfflineBanner,
  SuccessState
} from '../components/StateViews'
import { useJobsStore } from '../stores/jobs'

const SOURCE_OPTIONS = [
  { value: 'adzuna', label: 'Adzuna' },
  { value: 'jooble', label: 'Jooble' },
  { value: 'remotive', label: 'Remotive' },
  { value: 'remoteok', label: 'RemoteOK' },
  { value: 'himalayas', label: 'Himalayas' },
  { value: 'greenhouse', label: 'Greenhouse' },
  { value: 'lever', label: 'Lever' },
  { value: 'ashby', label: 'Ashby' },
  { value: 'naukri', label: 'Naukri (Experimental)' },
  { value: 'internshala', label: 'Internshala (Experimental)' },
  { value: 'unstop', label: 'Unstop (Experimental)' }
] as const

const TYPE_OPTIONS: Array<{ value: '' | JobType; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'job', label: 'Job' },
  { value: 'internship', label: 'Internship' },
  { value: 'trainee', label: 'Trainee' }
]

const inputClass = 'w-full rounded-md border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25'
const labelClass = 'block text-xs font-medium text-slate-600'

export interface JobsProps {
  onOpenJob?: (jobId: number) => void
  onGoSources?: () => void
}

export default function Jobs({ onOpenJob, onGoSources }: JobsProps = {}): React.JSX.Element {
  const jobs = useJobsStore((state) => state.jobs)
  const resumes = useJobsStore((state) => state.resumes)
  const filter = useJobsStore((state) => state.filter)
  const loading = useJobsStore((state) => state.loading)
  const error = useJobsStore((state) => state.error)
  const load = useJobsStore((state) => state.load)
  const setFilter = useJobsStore((state) => state.setFilter)
  const toggleSaved = useJobsStore((state) => state.toggleSaved)
  const hideJob = useJobsStore((state) => state.hideJob)
  const setDefaultResume = useJobsStore((state) => state.setDefaultResume)

  const [searchText, setSearchText] = useState(() => filter.query ?? '')
  const [locationText, setLocationText] = useState(() => filter.location ?? '')
  const [sourceValue, setSourceValue] = useState(() => filter.sources?.[0] ?? '')
  const [typeValue, setTypeValue] = useState<'' | JobType>(() => filter.jobType ?? '')
  const [savedOnly, setSavedOnly] = useState(() => filter.savedOnly === true)
  const [minMatch, setMinMatch] = useState(() => filter.minMatch ?? 0)
  const [notice, setNotice] = useState<string | null>(null)
  const skipFirstDebounce = useRef(true)

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== '/') return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }
      event.preventDefault()
      document.getElementById('job-search')?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (skipFirstDebounce.current) {
      skipFirstDebounce.current = false
      return
    }
    const timer = setTimeout(() => {
      void setFilter({
        query: searchText.trim() ? searchText.trim() : undefined,
        location: locationText.trim() ? locationText.trim() : undefined
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText, locationText, setFilter])

  const defaultResume = resumes.find((resume) => resume.isDefault) ?? resumes[0]
  const hasActiveFilters = Object.keys(filter).length > 0

  function clearFilters(): void {
    setSearchText('')
    setLocationText('')
    setSourceValue('')
    setTypeValue('')
    setSavedOnly(false)
    setMinMatch(0)
    void setFilter({
      query: undefined,
      location: undefined,
      sources: undefined,
      jobType: undefined,
      savedOnly: undefined,
      minMatch: undefined
    })
  }

  async function handleToggleSaved(job: Job): Promise<void> {
    await toggleSaved(job)
    setNotice(job.savedAt ? 'Removed from saved jobs.' : 'Job saved.')
  }

  async function handleHide(job: Job): Promise<void> {
    await hideJob(job)
    setNotice('Job hidden.')
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Jobs</h1>
          <p className="mt-1 text-sm text-slate-500">
            Fresher and internship roles, ranked by how well they match your resume.
          </p>
        </div>

        {resumes.length > 0 ? (
          <label className="block text-sm" htmlFor="match-resume">
            <span className={`${labelClass} mb-1`}>Match against</span>
            <select
              id="match-resume"
              value={defaultResume ? String(defaultResume.id) : ''}
              onChange={(event) => void setDefaultResume(Number(event.target.value))}
              className="w-56 rounded-md border border-line bg-white px-3 py-2 text-sm"
            >
              {resumes.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.name}
                  {resume.isDefault ? ' (default)' : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm text-slate-500">
            Add a resume to see match scores.
          </p>
        )}
      </div>

      <div className="sticky top-4 z-10 grid gap-4 rounded-2xl border border-line bg-white p-4 shadow-card md:grid-cols-2 xl:grid-cols-4">
        <label className="block text-sm" htmlFor="job-search">
          <span className={`${labelClass} mb-1`}>Search jobs</span>
          <input
            id="job-search"
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Title, company, keyword…"
            className={inputClass}
          />
          <span className="mt-1 block text-[11px] text-slate-400">
            Press / to focus search
          </span>
        </label>

        <label className="block text-sm" htmlFor="job-location">
          <span className={`${labelClass} mb-1`}>Location</span>
          <input
            id="job-location"
            type="text"
            value={locationText}
            onChange={(event) => setLocationText(event.target.value)}
            placeholder="City or Remote"
            className={inputClass}
          />
        </label>

        <label className="block text-sm" htmlFor="job-source">
          <span className={`${labelClass} mb-1`}>Source</span>
          <select
            id="job-source"
            value={sourceValue}
            onChange={(event) => {
              const value = event.target.value
              setSourceValue(value)
              void setFilter({ sources: value ? [value] : undefined })
            }}
            className={inputClass}
          >
            <option value="">All sources</option>
            {SOURCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm" htmlFor="job-type">
          <span className={`${labelClass} mb-1`}>Type</span>
          <select
            id="job-type"
            value={typeValue}
            onChange={(event) => {
              const value = event.target.value as '' | JobType
              setTypeValue(value)
              void setFilter({ jobType: value ? value : undefined })
            }}
            className={inputClass}
          >
            {TYPE_OPTIONS.map((option) => (
              <option key={option.label} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-700" htmlFor="saved-only">
          <input
            id="saved-only"
            type="checkbox"
            checked={savedOnly}
            onChange={(event) => {
              setSavedOnly(event.target.checked)
              void setFilter({ savedOnly: event.target.checked ? true : undefined })
            }}
            className="h-4 w-4 accent-[#0f766e]"
          />
          Saved only
        </label>

        <div className="md:col-span-2 xl:col-span-3">
          <label className="block text-sm" htmlFor="min-match">
            <span className={`${labelClass} mb-1`}>
              Min match{' '}
              <span className="font-semibold text-ink">
                {minMatch === 0 ? 'Any' : `${minMatch}%`}
              </span>
            </span>
            <input
              id="min-match"
              type="range"
              min={0}
              max={100}
              step={10}
              value={minMatch}
              onChange={(event) => {
                const value = Number(event.target.value)
                setMinMatch(value)
                void setFilter({ minMatch: value === 0 ? undefined : value })
              }}
              className="w-full accent-[#0f766e]"
            />
          </label>
        </div>
      </div>

      <OfflineBanner />

      {error && (
        <ErrorState title="Could not load jobs" message={error} onRetry={() => void load()} />
      )}

      {loading && jobs.length === 0 && !error ? (
        <div role="status" aria-label="Loading jobs" className="space-y-4">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="animate-pulse rounded-2xl border border-line bg-white p-5 shadow-card"
            >
              <div className="h-4 w-1/3 rounded bg-slate-200" />
              <div className="mt-3 h-3 w-1/2 rounded bg-slate-100" />
              <div className="mt-4 flex gap-2">
                <div className="h-6 w-20 rounded-full bg-slate-100" />
                <div className="h-6 w-28 rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
          <span className="sr-only">Loading jobs…</span>
        </div>
      ) : jobs.length === 0 && !error ? (
        hasActiveFilters ? (
          <NoResultsState
            title="No jobs match these filters"
            description="Try a different search, location, or a lower minimum match."
            onClear={clearFilters}
          />
        ) : (
          <EmptyState
            title="No jobs yet — add a source"
            description="Jobs you discover from your sources will appear here, ranked by resume match."
            actionLabel={onGoSources ? 'Add a source' : undefined}
            onAction={onGoSources}
          />
        )
      ) : (
        <>
          {notice && (
            <SuccessState message={notice} onDismiss={() => setNotice(null)} />
          )}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <p className="text-sm text-slate-500 tabular-nums" role="status">
                {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}
              </p>
              <span className="text-xs text-slate-400">Best match first</span>
            </div>
            <button
              type="button"
              disabled={jobs.length === 0}
              onClick={() => downloadCsv('hirebridge-jobs.csv', jobsToCsv(jobs))}
              className="rounded-md border border-line px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-50"
            >
              Export CSV
            </button>
          </div>
          <div className="space-y-4">
            {jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                onOpen={onOpenJob ? (job) => onOpenJob(job.id) : undefined}
                onToggleSaved={handleToggleSaved}
                onHide={handleHide}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
