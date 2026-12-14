import { create } from 'zustand'
import { invoke } from '../lib/ipc'

export const WIZARD_STEP_KEYS = ['resume', 'ai', 'gmail'] as const
export type WizardStepKey = (typeof WIZARD_STEP_KEYS)[number]

export const DONE_STEP = WIZARD_STEP_KEYS.length

function isStepKey(value: string): value is WizardStepKey {
  return (WIZARD_STEP_KEYS as readonly string[]).includes(value)
}

function firstUnfinishedStep(completed: WizardStepKey[]): number {
  const next = WIZARD_STEP_KEYS.findIndex((key) => !completed.includes(key))
  return next === -1 ? DONE_STEP : next
}

export interface WizardState {
  step: number
  ready: boolean
  finished: boolean
  completedSteps: WizardStepKey[]
  load(): Promise<void>
  goTo(step: number): void
  completeStep(key: WizardStepKey): void
  finish(): Promise<void>
  reset(): void
}

const initialState = {
  step: 0,
  ready: false,
  finished: false,
  completedSteps: [] as WizardStepKey[]
}

export const useWizardStore = create<WizardState>()((set, get) => ({
  ...initialState,

  async load() {
    const [stepsResult, completedResult] = await Promise.all([
      invoke('settings:get', { key: 'wizard.completedSteps' }),
      invoke('settings:get', { key: 'wizard.completed' })
    ])

    const completedSteps = (stepsResult.value ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(isStepKey)
    const finished = completedResult.value === 'true'

    set({
      completedSteps,
      finished,
      step: finished ? DONE_STEP : firstUnfinishedStep(completedSteps),
      ready: true
    })
  },

  goTo(step) {
    set({ step })
  },

  completeStep(key) {
    const completedSteps = get().completedSteps
    if (completedSteps.includes(key)) return
    set({ completedSteps: [...completedSteps, key] })
  },

  async finish() {
    if (get().finished) return
    const completedSteps = get().completedSteps

    await invoke('settings:set', {
      key: 'wizard.completedSteps',
      value: completedSteps.join(',')
    })
    await invoke('settings:set', { key: 'wizard.completed', value: 'true' })
    set({ finished: true })
  },

  reset() {
    set({ ...initialState })
  }
}))
