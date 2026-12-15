// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  NoInternetState,
  NoResultsState,
  OfflineBanner,
  PermissionDeniedState,
  SessionExpiredState,
  SuccessState,
  classifyError
} from '../../src/renderer/components/StateViews'

afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true
  })
})

describe('state views', () => {
  test('empty state renders action callback', () => {
    const onAction = vi.fn()
    render(
      <EmptyState
        title="No jobs yet — add a source"
        description="Jobs will appear here."
        actionLabel="Add a source"
        onAction={onAction}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /add a source/i }))
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  test('no results state offers clear-filters', () => {
    const onClear = vi.fn()
    render(
      <NoResultsState
        title="No jobs match these filters"
        description="Try a different search."
        onClear={onClear}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  test('loading state shows slow-connection hint after the threshold', () => {
    vi.useFakeTimers()
    render(<LoadingState label="Loading jobs…" slowAfterMs={8000} />)

    expect(screen.getByText('Loading jobs…')).toBeInTheDocument()
    expect(screen.queryByText(/slow connection/i)).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(8000)
    })
    expect(screen.getByText(/slow connection/i)).toBeInTheDocument()
  })

  test('error, permission, session, offline, and success states render distinctly', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <ErrorState title="Could not load jobs" message="Boom" onRetry={onRetry} />
    )
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(<PermissionDeniedState message="Gmail rejected the App Password." />)
    expect(screen.getByText(/permission denied/i)).toBeInTheDocument()
    expect(screen.getByText(/Gmail rejected/)).toBeInTheDocument()

    rerender(<SessionExpiredState message="401 unauthorized" />)
    expect(screen.getByText(/session expired/i)).toBeInTheDocument()

    rerender(<NoInternetState />)
    expect(screen.getByText(/no internet connection/i)).toBeInTheDocument()

    rerender(<SuccessState message="Email sent! Message ID: msg-1" />)
    expect(screen.getByRole('status')).toHaveTextContent('msg-1')
  })

  test('success state can be dismissed', () => {
    const onDismiss = vi.fn()
    render(<SuccessState message="Job saved." onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  test('offline banner appears only when the browser is offline', () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false
    })
    const { rerender } = render(<OfflineBanner />)
    expect(screen.getByText(/you are offline/i)).toBeInTheDocument()

    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true
    })
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    rerender(<OfflineBanner />)
    expect(screen.queryByText(/you are offline/i)).not.toBeInTheDocument()
  })
})

describe('classifyError', () => {
  test('maps provider and mail errors to useful kinds', () => {
    expect(classifyError(new Error('535-5.7.8 Username and Password not accepted'))).toBe(
      'permission'
    )
    expect(classifyError(new Error('openai rejected the API key (HTTP 401)'))).toBe(
      'session'
    )
    expect(classifyError(new Error('fetch failed'))).toBe('network')
    expect(classifyError(new Error('Request timed out after 15000ms'))).toBe('network')
    expect(classifyError(new Error('Something else broke'))).toBe('generic')
  })
})
