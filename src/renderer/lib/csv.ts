import type { Application, Job } from '../../shared/ipc'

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

export function escapeCsvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n')
}

export function jobsToCsv(jobs: Job[]): string {
  return toCsv(
    [
      'Title',
      'Company',
      'Location',
      'Type',
      'Apply route',
      'Match score',
      'Salary',
      'Experience',
      'Posted',
      'URL'
    ],
    jobs.map((job) => [
      job.title,
      job.company,
      job.location,
      TYPE_LABELS[job.jobType],
      APPLY_ROUTE_LABELS[job.applyMethod],
      job.matchScore,
      job.salaryText,
      job.experienceText,
      job.postedAt,
      job.url
    ])
  )
}

export function applicationsToCsv(
  applications: Application[],
  jobsById: Map<number, Job>
): string {
  return toCsv(
    ['Job title', 'Company', 'Status', 'Applied', 'Follow-up', 'Notes', 'URL'],
    applications.map((application) => {
      const job = jobsById.get(application.jobId)
      return [
        job?.title ?? `Job #${application.jobId}`,
        job?.company ?? '',
        application.status,
        application.appliedAt,
        application.followUpAt,
        application.notes,
        job?.url ?? ''
      ]
    })
  )
}

/** Downloads CSV text via a temporary anchor (Electron/Chromium save flow). */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
