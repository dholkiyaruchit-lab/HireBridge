const navItems = ['Jobs', 'ATS check', 'Tracker', 'Sources', 'Settings']

export default function App(): React.JSX.Element {
  return (
    <div className="flex h-full bg-surface text-ink">
      <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-white px-4 py-5">
        <div className="flex items-center gap-3 px-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-accent text-sm font-semibold text-white">
            O
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">HireBridge</div>
            <div className="text-xs text-slate-500">Fresher job search</div>
          </div>
        </div>

        <nav className="mt-8 space-y-1">
          {navItems.map((item, index) => (
            <button
              key={item}
              type="button"
              disabled={index !== 0}
              className={
                index === 0
                  ? 'w-full rounded-md bg-surface px-3 py-2 text-left text-sm font-medium text-ink'
                  : 'w-full cursor-default rounded-md px-3 py-2 text-left text-sm text-slate-400'
              }
            >
              {item}
            </button>
          ))}
        </nav>

        <div className="mt-auto rounded-lg border border-line bg-surface p-3 text-xs leading-relaxed text-slate-600">
          Runs on your PC. Your API keys, resume, and emails stay local.
        </div>
      </aside>

      <main className="flex-1 overflow-auto">
        <header className="border-b border-line bg-white px-8 py-4">
          <h1 className="text-lg font-semibold">Jobs</h1>
          <p className="text-sm text-slate-500">Find fresher and internship roles that match your resume.</p>
        </header>

        <section className="mx-auto max-w-3xl p-8">
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <h2 className="text-base font-semibold">No jobs yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Add a job source to start finding fresher and internship roles. Setup takes a minute.
            </p>
            <button
              type="button"
              disabled
              className="mt-5 rounded-md bg-accent px-4 py-2 text-sm font-medium text-white opacity-60"
            >
              Add a source
            </button>
            <p className="mt-3 text-xs text-slate-400">Job sources and Gmail connection arrive in setup.</p>
          </div>
        </section>
      </main>
    </div>
  )
}
