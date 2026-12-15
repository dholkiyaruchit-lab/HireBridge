import { useEffect, useState } from 'react'
import type { Application, Contact, Job } from '../../shared/ipc'
import { invoke } from '../lib/ipc'
import ProjectIdeas from '../components/ProjectIdeas'
import StatusBadge from '../components/StatusBadge'
import {
  ErrorNotice,
  LoadingState,
  OfflineBanner,
  SuccessState
} from '../components/StateViews'

const TYPE_LABELS: Record<Job['jobType'], string> = {
  job: 'Job',
  internship: 'Internship',
  trainee: 'Trainee'
}

const APPLY_ROUTE_LABELS: Record<Job['applyMethod'], string> = {
  email: 'Apply by email',
  external: 'External application',
  walk_in: 'Walk-in',
  unknown: 'Apply route unknown'
}

export interface JobDetailProps {
  jobId: number
  onBack?: () => void
  onCompose?: (job: Job) => void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function openExternal(url: string | null | undefined): void {
  if (!url || !/^https?:\/\//i.test(url)) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

function walkInInstructions(description: string): string[] {
  const lines = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const relevant = lines.filter((line) =>
    /walk|venue|address|report|bring|date|time|timing/i.test(line)
  )
  return relevant.length > 0 ? relevant : lines.slice(0, 3)
}

const primaryButtonClass =
  'rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-60'
const secondaryButtonClass =
  'rounded-md border border-line px-4 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-60'

export default function JobDetail({
  jobId,
  onBack,
  onCompose
}: JobDetailProps): React.JSX.Element {
  const [job, setJob] = useState<Job | null>(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [applied, setApplied] = useState<Application | null>(null)
  const [confirmingApplied, setConfirmingApplied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [findingContacts, setFindingContacts] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function load(): Promise<void> {
      setLoading(true)
      setError(null)
      const [jobResult, contactsResult] = await Promise.allSettled([
        invoke('jobs:get', { id: jobId }),
        invoke('contacts:list', { jobId })
      ])
      if (cancelled) return

      if (jobResult.status === 'fulfilled') {
        setJob(jobResult.value)
      } else {
        setJob(null)
        setError(errorMessage(jobResult.reason))
      }
      setContacts(contactsResult.status === 'fulfilled' ? contactsResult.value : [])
      setLoading(false)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [jobId])

  async function copyEmail(email: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(email)
      setNotice(`Copied ${email}`)
    } catch {
      setError('Could not copy the email address.')
    }
  }

  async function findContacts(): Promise<void> {
    if (!job) return
    setFindingContacts(true)
    setError(null)
    try {
      const found = await invoke('contacts:find', { jobId: job.id })
      setContacts(found)
      if (found.length > 0) {
        setNotice(`Found ${found.length} contact${found.length === 1 ? '' : 's'}.`)
      } else {
        setNotice('No contact email found in the JD or on the company website.')
      }
    } catch (findError) {
      setError(errorMessage(findError))
    } finally {
      setFindingContacts(false)
    }
  }

  async function toggleSaved(): Promise<void> {
    if (!job) return
    const saved = job.savedAt === null
    try {
      await invoke('jobs:save', { id: job.id, saved })
      setJob({ ...job, savedAt: saved ? new Date().toISOString() : null })
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  async function hideJob(): Promise<void> {
    if (!job) return
    try {
      await invoke('jobs:hide', { id: job.id, hidden: true })
      if (onBack) onBack()
      else {
        setJob({ ...job, hiddenAt: new Date().toISOString() })
        setNotice('Job hidden.')
      }
    } catch (hideError) {
      setError(errorMessage(hideError))
    }
  }

  async function confirmApplied(): Promise<void> {
    if (!job) return
    setBusy(true)
    setError(null)
    try {
      const application = await invoke('applications:create', {
        jobId: job.id,
        status: 'applied'
      })
      setApplied(application)
      setConfirmingApplied(false)
      setNotice('Marked as applied. You can track follow-ups in the Tracker.')
    } catch (createError) {
      setError(errorMessage(createError))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <section className="mx-auto w-full max-w-4xl p-8">
        <LoadingState label="Loading job…" />
      </section>
    )
  }

  if (error && !job) {
    return (
      <section className="mx-auto w-full max-w-4xl space-y-4 p-8">
        <ErrorNotice message={error} />
        {onBack && (
          <button type="button" onClick={onBack} className={secondaryButtonClass}>
            Back to jobs
          </button>
        )}
      </section>
    )
  }

  if (!job) return <section className="mx-auto w-full max-w-4xl p-8" />

  const saved = job.savedAt !== null
  const externalUrl = job.applyUrl ?? job.url
  const showCompose = job.applyMethod === 'email' || job.applyMethod === 'unknown'
  const showExternalLink =
    job.applyMethod === 'external' || job.applyMethod === 'unknown'
  const showMarkApplied = job.applyMethod !== 'email' && !applied
  const instructions = walkInInstructions(job.description)

  return (
    <section className="mx-auto w-full max-w-4xl space-y-5 p-8">
      {onBack && (
        <button type="button" onClick={onBack} className="text-sm text-slate-500 hover:text-ink">
          ← Back to jobs
        </button>
      )}

      <div className="rounded-2xl border border-line bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold leading-snug text-ink">{job.title}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {job.company}
              {job.location ? ` · ${job.location}` : ''}
            </p>
          </div>
          <span
            aria-label={
              job.matchScore === null ? 'No match score' : `Match score ${job.matchScore}%`
            }
            className={
              job.matchScore === null
                ? 'rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium text-slate-400'
                : 'rounded-full bg-accent px-3 py-1 text-sm font-semibold text-white'
            }
          >
            {job.matchScore === null ? '—' : `${job.matchScore}% match`}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-slate-700">
            {TYPE_LABELS[job.jobType]}
          </span>
          <span className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-slate-700">
            {APPLY_ROUTE_LABELS[job.applyMethod]}
          </span>
          {job.salaryText && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-slate-600">
              {job.salaryText}
            </span>
          )}
          {job.experienceText && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-slate-600">
              {job.experienceText}
            </span>
          )}
          {applied && <StatusBadge status={applied.status} />}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            aria-label={`${saved ? 'Unsave' : 'Save'} job ${job.title}`}
            onClick={() => void toggleSaved()}
            className={saved ? primaryButtonClass : secondaryButtonClass}
          >
            {saved ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            aria-label={`Hide job ${job.title}`}
            onClick={() => void hideJob()}
            className={secondaryButtonClass}
          >
            Hide
          </button>
        </div>
      </div>

      <OfflineBanner />

      {error && <ErrorNotice message={error} />}
      {notice && <SuccessState message={notice} />}

      <div className="rounded-2xl border border-accent/30 bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">How to apply</h2>

        {job.applyMethod === 'email' && (
          <div className="mt-3 space-y-3">
            <p className="text-sm leading-relaxed text-slate-600">
              You can apply by email from HireBridge. We will draft a tailored email for you to
              review before sending.
            </p>
            {contacts[0] && (
              <p className="text-sm text-slate-700">
                Send to <span className="font-medium text-ink">{contacts[0].email}</span>
              </p>
            )}
          </div>
        )}

        {job.applyMethod === 'external' && (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            This role applies on the company portal. HireBridge opens the application link in your
            browser and you complete the form there.
          </p>
        )}

        {job.applyMethod === 'walk_in' && (
          <div className="mt-3 space-y-3">
            <p className="text-sm leading-relaxed text-slate-600">
              Walk-in / offline application. Follow the venue and timing instructions below and
              carry a printed copy of your resume.
            </p>
            {instructions.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {instructions.map((line, index) => (
                  <li key={`${line}-${index}`}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {job.applyMethod === 'unknown' && (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            We could not find a clear application route for this job. You can open the original
            posting, compose an email if you find a contact, or mark it as applied later.
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {showExternalLink && (
            <button
              type="button"
              onClick={() => openExternal(externalUrl)}
              className={primaryButtonClass}
            >
              Open application link
            </button>
          )}
          {showCompose && (
            <button
              type="button"
              onClick={() => onCompose?.(job)}
              className={showExternalLink ? secondaryButtonClass : primaryButtonClass}
            >
              Compose application email
            </button>
          )}
          {showMarkApplied && !confirmingApplied && (
            <button
              type="button"
              onClick={() => setConfirmingApplied(true)}
              className={showExternalLink || showCompose ? secondaryButtonClass : primaryButtonClass}
            >
              Mark as applied
            </button>
          )}
        </div>

        {showMarkApplied && confirmingApplied && (
          <div
            role="alertdialog"
            aria-label="Confirm mark as applied"
            className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4"
          >
            <p className="text-sm font-medium text-amber-900">
              Mark this job as applied in your tracker?
            </p>
            <p className="mt-1 text-sm text-amber-800">
              Only confirm if you have already submitted the application outside HireBridge.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void confirmApplied()}
                disabled={busy}
                className={primaryButtonClass}
              >
                {busy ? 'Saving…' : 'Confirm applied'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingApplied(false)}
                disabled={busy}
                className={secondaryButtonClass}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {applied && (
          <p className="mt-3 text-sm text-slate-600">
            Application tracked in your Tracker.
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-line bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Contacts</h2>
          <button
            type="button"
            onClick={() => void findContacts()}
            disabled={findingContacts}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
          >
            {findingContacts ? 'Finding…' : 'Find contacts'}
          </button>
        </div>
        {contacts.length > 0 ? (
          <ul className="mt-3 space-y-3">
            {contacts.map((contact) => (
              <li key={contact.id} className="text-sm text-slate-700">
                <span className="font-medium text-ink">{contact.email}</span>
                <button
                  type="button"
                  aria-label={`Copy ${contact.email}`}
                  onClick={() => void copyEmail(contact.email)}
                  className="ml-2 rounded-md border border-line px-2 py-0.5 text-xs font-medium text-slate-600 hover:border-accent hover:text-accent"
                >
                  Copy
                </button>
                {contact.name ? ` · ${contact.name}` : ''}
                {contact.role ? ` · ${contact.role}` : ''}
                <span className="text-slate-400">
                  {' · '}
                  {contact.source}
                  {` · ${Math.round(contact.confidence * 100)}% confidence`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-500">
            No contacts found yet. Use Find contacts to search the job description and
            company website.
          </p>
        )}
      </div>

      <ProjectIdeas jobId={job.id} />

      <div className="rounded-2xl border border-line bg-white p-6 shadow-card">
        <h2 className="text-base font-semibold text-ink">Job description</h2>
        <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">
          {job.description || 'No description provided.'}
        </div>
      </div>
    </section>
  )
}
