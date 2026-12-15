import { useEffect, useState } from 'react'
import type { ProjectIdea } from '../../shared/ipc'
import { invoke } from '../lib/ipc'

export interface ProjectIdeasProps {
  jobId?: number
  ideas?: ProjectIdea[]
  onSuggest?: () => void | Promise<void>
  suggestDisabled?: boolean
  disabledReason?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function ProjectIdeas({
  jobId,
  ideas: ideasProp,
  onSuggest,
  suggestDisabled = false,
  disabledReason
}: ProjectIdeasProps): React.JSX.Element {
  const [loadedIdeas, setLoadedIdeas] = useState<ProjectIdea[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (ideasProp !== undefined || jobId === undefined) return
    let cancelled = false
    invoke('projects:list', { jobId })
      .then((ideas) => {
        if (!cancelled) setLoadedIdeas(ideas)
      })
      .catch(() => {
        // The panel is an enhancement; failing to load saved ideas must not
        // break the host page.
      })
    return () => {
      cancelled = true
    }
  }, [jobId, ideasProp])

  const ideas = ideasProp ?? loadedIdeas
  const canSuggest = onSuggest !== undefined || jobId !== undefined

  async function suggest(): Promise<void> {
    setError(null)
    if (onSuggest) {
      await onSuggest()
      return
    }
    if (jobId === undefined) return
    setBusy(true)
    try {
      const next = await invoke('projects:suggest', { jobId })
      setLoadedIdeas(next)
    } catch (suggestError) {
      setError(errorMessage(suggestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="Project ideas"
      className="rounded-2xl border border-line bg-white p-6 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-ink">Project ideas</h2>
        {canSuggest && (
          <button
            type="button"
            onClick={() => void suggest()}
            disabled={busy || suggestDisabled}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-[#115e59] disabled:opacity-50"
          >
            {busy ? 'Suggesting…' : 'Suggest projects'}
          </button>
        )}
      </div>

      {disabledReason && <p className="mt-2 text-sm text-slate-500">{disabledReason}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-amber-900">
          {error}
        </p>
      )}

      {jobId === undefined && ideasProp === undefined ? (
        <p className="mt-3 text-sm text-slate-500">
          Save a job to get project ideas tailored to it.
        </p>
      ) : ideas.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">
          No project ideas yet. Generate fresher-scale ideas tailored to this job.
        </p>
      ) : (
        <ul className="mt-4 space-y-4">
          {ideas.map((idea, index) => (
            <li key={`${idea.title}-${idea.id ?? index}`} className="rounded-lg border border-line p-4">
              <h3 className="text-sm font-semibold text-ink">{idea.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{idea.summary}</p>

              {idea.stack.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Stack">
                  {idea.stack.map((item) => (
                    <li
                      key={item}
                      className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-slate-700"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}

              {idea.features.length > 0 && (
                <>
                  <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Features
                  </h4>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {idea.features.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                </>
              )}

              {idea.resumeBullets.length > 0 && (
                <>
                  <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Resume bullets
                  </h4>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {idea.resumeBullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
