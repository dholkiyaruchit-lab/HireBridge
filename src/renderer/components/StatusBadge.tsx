import type { Application } from '../../shared/ipc'

type ApplicationStatus = Application['status']

const LABELS: Record<ApplicationStatus, string> = {
  applied: 'Applied',
  replied: 'Replied',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn'
}

const CLASSES: Record<ApplicationStatus, string> = {
  applied: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  replied: 'border-amber-200 bg-amber-50 text-amber-800',
  interview: 'border-sky-200 bg-sky-50 text-sky-700',
  offer: 'border-violet-200 bg-violet-50 text-violet-700',
  rejected: 'border-rose-200 bg-rose-50 text-rose-700',
  withdrawn: 'border-line bg-surface text-slate-500'
}

export default function StatusBadge({
  status
}: {
  status: ApplicationStatus
}): React.JSX.Element {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium ${CLASSES[status]}`}
    >
      {LABELS[status]}
    </span>
  )
}
