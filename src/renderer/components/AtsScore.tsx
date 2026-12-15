import type { AtsResult } from '../../shared/ipc'

function KeywordChips({
  title,
  keywords,
  tone
}: {
  title: string
  keywords: string[]
  tone: 'matched' | 'missing'
}): React.JSX.Element {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {keywords.length === 0 ? (
        <p className="mt-2 text-sm text-slate-400">None</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {keywords.map((keyword) => (
            <li
              key={keyword}
              className={
                tone === 'matched'
                  ? 'rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700'
                  : 'rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800'
              }
            >
              {keyword}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function AtsScore({
  result
}: {
  result: AtsResult
}): React.JSX.Element {
  return (
    <section
      aria-label="ATS report"
      className="rounded-2xl border border-line bg-white p-6 shadow-card"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-4xl font-bold tracking-tight text-[#115e59] tabular-nums">{result.score}/100</p>
          <p className="mt-1 text-sm text-slate-600">
            Detected: {result.profileLabel}
          </p>
          <p className="text-xs text-slate-400">
            {result.cached ? 'Cached report' : 'Fresh deterministic score'}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <KeywordChips
          title="Matched keywords"
          keywords={result.matchedKeywords}
          tone="matched"
        />
        <KeywordChips
          title="Missing keywords"
          keywords={result.missingKeywords}
          tone="missing"
        />
      </div>

      <h3 className="mt-6 text-sm font-semibold text-ink">Checklist</h3>
      <ul className="mt-2 space-y-2">
        {result.checklist.map((check) => (
          <li
            key={check.id}
            className="flex items-start gap-3 rounded-lg border border-line px-3 py-2 text-sm transition-shadow focus:border-accent focus:outline-none focus:ring-2 focus:ring-[#0f766e]/25"
          >
            <span
              aria-label={check.passed ? 'passed' : 'needs work'}
              className={
                check.passed
                  ? 'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700'
                  : 'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-800'
              }
            >
              {check.passed ? '✓' : '!'}
            </span>
            <span>
              <span className="font-medium text-ink">{check.label}</span>
              {!check.passed && check.fix && (
                <span className="block text-xs text-amber-800">{check.fix}</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 text-sm font-semibold text-ink">Fixes</h3>
      {result.fixes.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No fixes needed.</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {result.fixes.map((fix, index) => (
            <li key={`${fix}-${index}`}>{fix}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
