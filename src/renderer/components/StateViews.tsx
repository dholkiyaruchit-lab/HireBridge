import { useEffect, useState } from 'react'

export type ErrorKind = 'permission' | 'session' | 'network' | 'generic'

/** Classifies an unknown error into a user-meaningful state kind. */
export function classifyError(error: unknown): ErrorKind {
  const message = error instanceof Error ? error.message : String(error)
  if (/535|app password|password not accepted|permission|access denied|not allowed/i.test(message)) {
    return 'permission'
  }
  if (/401|403|unauthorized|session expired|invalid api key|api key.*(?:invalid|expired|rejected)|rejected the api key/i.test(message)) {
    return 'session'
  }
  if (/fetch failed|network|timeout|timed out|enotfound|econn|internet|offline/i.test(message)) {
    return 'network'
  }
  return 'generic'
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])
  return online
}

export function useSlowLoading(active = true, delayMs = 8000): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!active) {
      setSlow(false)
      return
    }
    const timer = setTimeout(() => setSlow(true), delayMs)
    return () => clearTimeout(timer)
  }, [active, delayMs])
  return slow
}

const actionButtonClass =
  'rounded-md border border-line bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-accent hover:text-accent'

function SymbolBadge({ symbol, tone }: { symbol: string; tone: string }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border text-sm font-bold ${tone}`}
    >
      {symbol}
    </span>
  )
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction
}: {
  title: string
  description?: string
  actionLabel?: string
  onAction?: () => void
}): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-card">
      <div className="flex justify-center">
        <SymbolBadge symbol="○" tone="border-line bg-surface text-slate-400" />
      </div>
      <h2 className="mt-3 text-base font-semibold text-ink">{title}</h2>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{description}</p>
      )}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className={`${actionButtonClass} mt-4`}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

export function NoResultsState({
  title,
  description,
  onClear
}: {
  title: string
  description?: string
  onClear?: () => void
}): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-card">
      <div className="flex justify-center">
        <SymbolBadge symbol="?" tone="border-line bg-surface text-slate-400" />
      </div>
      <h2 className="mt-3 text-base font-semibold text-ink">{title}</h2>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{description}</p>
      )}
      {onClear && (
        <button type="button" onClick={onClear} className={`${actionButtonClass} mt-4`}>
          Clear filters
        </button>
      )}
    </div>
  )
}

export function LoadingState({
  label = 'Loading…',
  slowAfterMs = 8000,
  slowMessage = 'Still loading — this can happen on a slow connection. Your local data is safe.'
}: {
  label?: string
  slowAfterMs?: number
  slowMessage?: string
}): React.JSX.Element {
  const slow = useSlowLoading(true, slowAfterMs)
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
      <span
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent"
      />
      <p className="text-sm text-slate-500">{label}</p>
      {slow && <p className="max-w-sm text-xs text-amber-800">{slowMessage}</p>}
    </div>
  )
}

function AlertShell({
  symbol,
  tone,
  title,
  children
}: {
  symbol: string
  tone: string
  title: string
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border p-4 shadow-card">
      <SymbolBadge symbol={symbol} tone={tone} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {children}
      </div>
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry
}: {
  title?: string
  message: string
  onRetry?: () => void
}): React.JSX.Element {
  return (
    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-card">
      <div className="flex items-start gap-3">
        <SymbolBadge symbol="!" tone="border-rose-200 bg-white text-rose-700" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-rose-900">{title}</p>
          <p className="mt-1 text-sm text-rose-800">{message}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className={`${actionButtonClass} mt-3`}>
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function PermissionDeniedState({ message }: { message: string }): React.JSX.Element {
  return (
    <AlertShell
      symbol="⦸"
      tone="border-amber-200 bg-white text-amber-700"
      title="Permission denied"
    >
      <p className="mt-1 text-sm text-amber-900">{message}</p>
      <p className="mt-1 text-xs text-amber-800">
        Check the account or key you entered in Settings, then try again.
      </p>
    </AlertShell>
  )
}

export function SessionExpiredState({
  message,
  actionLabel,
  onAction
}: {
  message: string
  actionLabel?: string
  onAction?: () => void
}): React.JSX.Element {
  return (
    <AlertShell symbol="◷" tone="border-violet-200 bg-white text-violet-700" title="Session expired">
      <p className="mt-1 text-sm text-violet-900">{message}</p>
      <p className="mt-1 text-xs text-violet-700">
        Your AI/Gmail sign-in may have expired. Reconnect in Settings, then try again.
      </p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className={`${actionButtonClass} mt-3`}>
          {actionLabel}
        </button>
      )}
    </AlertShell>
  )
}

export function NoInternetState({ message }: { message?: string }): React.JSX.Element {
  return (
    <AlertShell symbol="≋" tone="border-slate-300 bg-white text-slate-600" title="No internet connection">
      <p className="mt-1 text-sm text-slate-700">
        {message ??
          'Live sources, AI and Gmail need internet. Saved jobs and drafts on this PC still work offline.'}
      </p>
    </AlertShell>
  )
}

export function OfflineBanner(): React.JSX.Element | null {
  const online = useOnlineStatus()
  if (online) return null
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-slate-300 bg-white p-3 text-sm text-slate-700 shadow-card"
    >
      <SymbolBadge symbol="≋" tone="border-slate-300 bg-surface text-slate-500" />
      <p>
        <span className="font-semibold text-ink">You are offline.</span> Saved jobs and
        drafts on this PC still work; live sources, AI, and Gmail need internet.
      </p>
    </div>
  )
}

export function SuccessState({
  message,
  onDismiss
}: {
  message: string
  onDismiss?: () => void
}): React.JSX.Element {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-card"
    >
      <SymbolBadge symbol="✓" tone="border-emerald-200 bg-white text-emerald-700" />
      <p className="flex-1 text-sm text-emerald-900">{message}</p>
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
        >
          ×
        </button>
      )}
    </div>
  )
}

/** Picks the right alert component for an error message. */
export function ErrorNotice({
  message,
  onRetry
}: {
  message: string
  onRetry?: () => void
}): React.JSX.Element {
  switch (classifyError(message)) {
    case 'permission':
      return <PermissionDeniedState message={message} />
    case 'session':
      return <SessionExpiredState message={message} />
    case 'network':
      return <NoInternetState message={message} />
    default:
      return <ErrorState message={message} onRetry={onRetry} />
  }
}
