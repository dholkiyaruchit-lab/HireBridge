import { useEffect, useState } from 'react'
import logoUrl from './assets/hirebridge-logo.png'
import Ats from './pages/Ats'
import Compose from './pages/Compose'
import JobDetail from './pages/JobDetail'
import Jobs from './pages/Jobs'
import Onboarding from './pages/Onboarding'
import Roadmap from './pages/Roadmap'
import Settings from './pages/Settings'
import Sources from './pages/Sources'
import Tracker from './pages/Tracker'
import { useWizardStore } from './stores/wizard'

type Page = 'jobs' | 'jobDetail' | 'compose' | 'ats' | 'roadmap' | 'tracker' | 'sources' | 'settings'

const NAV_ITEMS: Array<{ key: string; label: string; page?: Page; disabled?: boolean }> = [
  { key: 'jobs', label: 'Jobs', page: 'jobs' },
  { key: 'ats', label: 'ATS check', page: 'ats' },
  { key: 'roadmap', label: 'Roadmap', page: 'roadmap' },
  { key: 'tracker', label: 'Tracker', page: 'tracker' },
  { key: 'sources', label: 'Sources', page: 'sources' },
  { key: 'settings', label: 'Settings', page: 'settings' }
]

export default function App(): React.JSX.Element {
  const wizardReady = useWizardStore((state) => state.ready)
  const wizardFinished = useWizardStore((state) => state.finished)
  const loadWizard = useWizardStore((state) => state.load)
  const [page, setPage] = useState<Page>('jobs')
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null)

  useEffect(() => {
    void loadWizard()
  }, [loadWizard])

  if (!wizardReady) {
    return (
      <div className="grid h-full place-items-center bg-surface text-sm text-slate-500">
        Loading HireBridge…
      </div>
    )
  }

  if (!wizardFinished) {
    return <Onboarding onFinish={() => setPage('jobs')} />
  }

  function openJob(jobId: number): void {
    setSelectedJobId(jobId)
    setPage('jobDetail')
  }

  const activeNavPage: Page =
    page === 'jobDetail' || page === 'compose' ? 'jobs' : page

  return (
    <div className="flex h-full bg-surface text-ink">
      <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-white px-4 py-5">
        <div className="flex items-center gap-3 px-2">
          <img
            src={logoUrl}
            alt="HireBridge logo"
            className="h-10 w-10 rounded-xl shadow-card ring-1 ring-line"
          />
          <div>
            <div className="text-sm font-bold tracking-tight leading-tight">HireBridge</div>
            <div className="text-xs text-slate-500">Fresher job search</div>
          </div>
        </div>

        <nav className="mt-8 space-y-1" aria-label="Main">
          {NAV_ITEMS.map((item) => {
            const active = item.page !== undefined && item.page === activeNavPage
            return (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                title={item.disabled ? 'Coming soon in setup' : undefined}
                onClick={() => {
                  if (item.page) setPage(item.page)
                }}
                className={
                  active
                    ? 'w-full rounded-lg bg-[#0f766e]/10 px-3 py-2.5 text-left text-sm font-semibold text-[#115e59] transition-colors'
                    : item.disabled
                      ? 'w-full cursor-default rounded-lg px-3 py-2.5 text-left text-sm text-slate-400'
                      : 'w-full rounded-lg px-3 py-2.5 text-left text-sm text-slate-600 transition-colors hover:bg-surface hover:text-ink'
                }
              >
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="mt-auto rounded-lg border border-line bg-surface p-3 text-xs leading-relaxed text-slate-600">
          Runs on your PC. Your API keys, resume, and emails stay local.
        </div>
      </aside>

      <main className="flex-1 overflow-auto">
        {page === 'jobs' && <Jobs onOpenJob={openJob} />}
        {page === 'jobDetail' && selectedJobId !== null && (
          <JobDetail
            jobId={selectedJobId}
            onBack={() => setPage('jobs')}
            onCompose={(job) => {
              setSelectedJobId(job.id)
              setPage('compose')
            }}
          />
        )}
        {page === 'compose' && selectedJobId !== null && (
          <Compose jobId={selectedJobId} onBack={() => setPage('jobDetail')} />
        )}
        {page === 'ats' && <Ats />}
        {page === 'roadmap' && <Roadmap />}
        {page === 'sources' && <Sources />}
        {page === 'settings' && <Settings />}
        {page === 'tracker' && (
          <Tracker
            onOpenJob={openJob}
            onFollowUp={(draft) => {
              setSelectedJobId(draft.jobId)
              setPage('compose')
            }}
          />
        )}
      </main>
    </div>
  )
}
