import type { Job } from '../../shared/ipc'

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

interface JobCardProps {
  job: Job
  onOpen?: (job: Job) => void
  onToggleSaved?: (job: Job) => void | Promise<void>
  onHide?: (job: Job) => void | Promise<void>
}

export default function JobCard({
  job,
  onOpen,
  onToggleSaved,
  onHide
}: JobCardProps): React.JSX.Element {
  const saved = job.savedAt !== null
  const tierClass =
    job.matchScore === null
      ? 'border-l-line'
      : job.matchScore >= 80
        ? 'border-l-accent'
        : job.matchScore >= 50
          ? 'border-l-amber-400'
          : 'border-l-slate-300'

  return (
    <article className={`rounded-2xl border border-line border-l-4 ${tierClass} bg-white p-5 shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lift`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          {onOpen ? (
            <button
              type="button"
              onClick={() => onOpen(job)}
              className="text-left text-base font-semibold leading-snug text-ink hover:text-accent"
            >
              {job.title}
            </button>
          ) : (
            <h3 className="text-base font-semibold leading-snug text-ink">{job.title}</h3>
          )}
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
              ? 'shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium text-slate-400 tabular-nums'
              : 'shrink-0 rounded-full bg-accent px-3 py-1.5 text-sm font-bold text-white shadow-sm tabular-nums'
          }
        >
          {job.matchScore === null ? '—' : `${job.matchScore}% match`}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-slate-700">
          {TYPE_LABELS[job.jobType]}
        </span>
        <span className="rounded-full border border-[#0f766e]/30 bg-[#0f766e]/5 px-2.5 py-1 font-medium text-[#115e59]">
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
      </div>

      <div className="mt-4 flex items-center justify-between gap-4">
        <p className="text-xs text-slate-400">
          {job.postedAt ? `Posted ${job.postedAt.slice(0, 10)}` : ''}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`${saved ? 'Unsave' : 'Save'} job ${job.title}`}
            onClick={() => void onToggleSaved?.(job)}
            className={
              saved
                ? 'rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white'
                : 'rounded-md border border-line px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent'
            }
          >
            {saved ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            aria-label={`Hide job ${job.title}`}
            onClick={() => void onHide?.(job)}
            className="rounded-md border border-line px-3 py-1.5 text-sm text-slate-500 hover:text-ink"
          >
            Hide
          </button>
        </div>
      </div>
    </article>
  )
}
