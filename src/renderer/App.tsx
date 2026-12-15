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

function NavIcon({ icon }: { icon: string }): React.JSX.Element {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-[18px] w-[18px] shrink-0',
    'aria-hidden': true
  }
  switch (icon) {
    case 'ats':
      return (
        <svg {...common}>
          <rect x="6" y="4" width="12" height="17" rx="2" />
          <path d="M9 4a3 3 0 0 1 6 0" />
          <path d="m9.5 13.5 2 2 3.5-4" />
        </svg>
      )
    case 'roadmap':
      return (
        <svg {...common}>
          <circle cx="6" cy="19" r="2.5" />
          <circle cx="18" cy="5" r="2.5" />
          <path d="M8.5 19H15a4 4 0 0 0 0-8h-6" strokeDasharray="3 3" />
        </svg>
      )
    case 'tracker':
      return (
        <svg {...common}>
          <path d="M3 6h12M3 12h12M3 18h7" />
          <path d="m16 18 2 2 4-4" />
        </svg>
      )
    case 'sources':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="5.5" rx="8" ry="3" />
          <path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" />
          <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...common}>
          <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
          <circle cx="15" cy="7" r="2.5" />
          <circle cx="9" cy="12" r="2.5" />
          <circle cx="17" cy="17" r="2.5" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <path d="M3 13h18" />
        </svg>
      )
  }
}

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
      <aside className="flex w-60 shrink-0 flex-col border-r border-black/20 bg-pine px-4 py-5 text-teal-50">
        <div className="flex items-center gap-3 px-2">
          <img
            src={logoUrl}
            alt="HireBridge logo"
            className="h-10 w-10 rounded-xl shadow-lift ring-1 ring-white/20"
          />
          <div>
            <div className="text-sm font-bold tracking-tight leading-tight text-white">HireBridge</div>
            <div className="text-xs text-teal-100/60">Fresher job search</div>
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
                aria-current={active ? 'page' : undefined}
                title={item.disabled ? 'Coming soon in setup' : undefined}
                onClick={() => {
                  if (item.page) setPage(item.page)
                }}
                className={
                  active
                    ? 'flex w-full items-center gap-2.5 rounded-lg bg-white px-3 py-2.5 text-left text-sm font-bold text-pine shadow-card transition-colors'
                    : item.disabled
                      ? 'flex w-full cursor-default items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-teal-100/40'
                      : 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-teal-50/75 transition-colors hover:bg-white/10 hover:text-white'
                }
              >
                <NavIcon icon={item.key} />
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="mt-auto rounded-xl border border-white/10 bg-white/5 p-3 text-xs leading-relaxed text-teal-50/70">
          Runs on your PC. Your API keys, resume, and emails stay local.
        </div>
      </aside>

      <main className="flex-1 overflow-auto">
        {page === 'jobs' && (
          <Jobs onOpenJob={openJob} onGoSources={() => setPage('sources')} />
        )}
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
