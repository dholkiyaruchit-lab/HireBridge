import { useEffect, useMemo, useState } from 'react'
import type { Application, EmailRecord, Job } from '../../shared/ipc'
import { invoke } from '../lib/ipc'
import { applicationsToCsv, downloadCsv } from '../lib/csv'
import StatusBadge from '../components/StatusBadge'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  NoResultsState,
  OfflineBanner,
  SuccessState
} from '../components/StateViews'

type ApplicationStatus = Application['status']

export interface FollowUpDraft {
  jobId: number
  to?: string
  subject: string
}

export interface TrackerProps {
  onOpenJob?: (jobId: number) => void
  onFollowUp?: (draft: FollowUpDraft) => void
}

const STATUS_OPTIONS: Array<{ value: ApplicationStatus; label: string }> = [
  { value: 'applied', label: 'Applied' },
  { value: 'replied', label: 'Replied' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' }
]

const DAY_MS = 24 * 60 * 60 * 1000

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseFollowUpDays(raw: string | null): number {
  if (raw === null) return 5
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5
}

function followUpSubject(original: string | undefined, jobTitle: string): string {
  const subject = original?.trim()
  if (!subject) return `Re: Application for ${jobTitle}`
  return /^re:\s*/i.test(subject) ? subject : `Re: ${subject}`
}

export default function Tracker({ onOpenJob, onFollowUp }: TrackerProps): React.JSX.Element {
  const [applications, setApplications] = useState<Application[]>([])
  const [jobsById, setJobsById] = useState<Map<number, Job>>(new Map())
  const [sentByJobId, setSentByJobId] = useState<Map<number, EmailRecord>>(new Map())
  const [followUpDays, setFollowUpDays] = useState(5)
  const [statusFilter, setStatusFilter] = useState<'' | ApplicationStatus>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function load(): Promise<void> {
    setLoading(true)
    setError(null)
    const [appsResult, jobsResult, emailsResult, settingsResult] =
      await Promise.allSettled([
        invoke('applications:list', {}),
        invoke('jobs:query', { includeHidden: true }),
        invoke('emails:list', {}),
        invoke('settings:get', { key: 'followup.days' })
      ])

      if (appsResult.status === 'fulfilled') setApplications(appsResult.value)
      else setError(errorMessage(appsResult.reason))

      if (jobsResult.status === 'fulfilled') {
        setJobsById(new Map(jobsResult.value.map((job) => [job.id, job])))
      }

      if (emailsResult.status === 'fulfilled') {
        const latest = new Map<number, EmailRecord>()
        for (const email of emailsResult.value) {
          if (email.status !== 'sent' || email.jobId === null) continue
          const current = latest.get(email.jobId)
          if (
            !current ||
            (email.sentAt ?? '').localeCompare(current.sentAt ?? '') > 0 ||
            ((email.sentAt ?? '') === (current.sentAt ?? '') && email.id > current.id)
          ) {
            latest.set(email.jobId, email)
          }
        }
        setSentByJobId(latest)
      }

      if (settingsResult.status === 'fulfilled') {
        setFollowUpDays(parseFollowUpDays(settingsResult.value.value))
      }
      setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [])

  const visibleApplications = useMemo(
    () =>
      statusFilter
        ? applications.filter((application) => application.status === statusFilter)
        : applications,
    [applications, statusFilter]
  )

  function followUpDraft(application: Application): FollowUpDraft | null {
    if (application.status !== 'applied') return null
    const dueAtMs = application.followUpAt
      ? Date.parse(application.followUpAt)
      : Date.parse(application.appliedAt) + followUpDays * DAY_MS
    if (!Number.isFinite(dueAtMs) || Date.now() < dueAtMs) return null

    const job = jobsById.get(application.jobId)
    const email = sentByJobId.get(application.jobId)
    return {
      jobId: application.jobId,
      ...(email ? { to: email.toEmail } : {}),
      subject: followUpSubject(email?.subject, job?.title ?? 'your application')
    }
  }

  async function changeStatus(
    application: Application,
    status: ApplicationStatus
  ): Promise<void> {
    setError(null)
    try {
      const updated = await invoke('applications:update', { id: application.id, status })
      setApplications((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry))
      )
      setNotice('Status updated.')
    } catch (updateError) {
      setError(errorMessage(updateError))
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Tracker</h1>
          <p className="mt-1 text-sm text-slate-500">
            Every application in one place. Update statuses as replies come in.
          </p>
        </div>

        <div className="flex items-end gap-3">
          <button
            type="button"
            disabled={visibleApplications.length === 0}
            onClick={() =>
              downloadCsv(
                'hirebridge-applications.csv',
                applicationsToCsv(visibleApplications, jobsById)
              )
            }
            className="rounded-md border border-line bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent disabled:opacity-50"
          >
            Export CSV
          </button>
          <label className="block text-sm" htmlFor="tracker-status-filter">
          <span className="mb-1 block text-xs font-medium text-slate-600">
            Filter by status
          </span>
          <select
            id="tracker-status-filter"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as '' | ApplicationStatus)
            }
            className="rounded-md border border-line bg-white px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          </label>
        </div>
      </div>

      <OfflineBanner />

      {error && (
        <ErrorState
          title="Could not load your tracker"
          message={error}
          onRetry={() => void load()}
        />
      )}
      {notice && <SuccessState message={notice} />}

      {loading ? (
        <LoadingState label="Loading applications…" />
      ) : visibleApplications.length === 0 ? (
        applications.length === 0 ? (
          <EmptyState
            title="No applications yet"
            description="Applications you send or mark as applied will appear here so you can track replies and follow-ups."
          />
        ) : (
          <NoResultsState
            title="No applications match this status"
            description="Try a different status filter."
            onClear={() => setStatusFilter('')}
          />
        )
      ) : (
        <div className="space-y-4">
          {visibleApplications.map((application) => {
            const job = jobsById.get(application.jobId)
            const draft = followUpDraft(application)
            const title = job?.title ?? `Job #${application.jobId}`

            return (
              <article
                key={application.id}
                className="rounded-2xl border border-line bg-white p-5 shadow-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    {onOpenJob ? (
                      <button
                        type="button"
                        onClick={() => onOpenJob(application.jobId)}
                        className="text-left text-base font-semibold text-ink hover:text-accent"
                      >
                        {title}
                      </button>
                    ) : (
                      <h2 className="text-base font-semibold text-ink">{title}</h2>
                    )}
                    <p className="mt-1 text-sm text-slate-600">
                      {job
                        ? `${job.company}${job.location ? ` · ${job.location}` : ''}`
                        : 'Saved job'}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Applied {application.appliedAt.slice(0, 10)}
                      {application.followUpAt
                        ? ` · Follow up ${application.followUpAt.slice(0, 10)}`
                        : ''}
                    </p>
                  </div>
                  <StatusBadge status={application.status} />
                </div>

                {application.notes && (
                  <p className="mt-3 text-sm text-slate-600">{application.notes}</p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <label
                    className="flex items-center gap-2 text-sm text-slate-600"
                    htmlFor={`status-${application.id}`}
                  >
                    Status
                    <select
                      id={`status-${application.id}`}
                      aria-label={`Status for ${title}`}
                      value={application.status}
                      onChange={(event) =>
                        void changeStatus(
                          application,
                          event.target.value as ApplicationStatus
                        )
                      }
                      className="rounded-md border border-line px-2 py-1.5 text-sm"
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {draft && (
                    <button
                      type="button"
                      onClick={() => onFollowUp?.(draft)}
                      className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-[#115e59]"
                    >
                      Follow up
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
