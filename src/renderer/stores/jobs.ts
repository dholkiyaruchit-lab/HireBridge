import { create } from 'zustand'
import type { Job, JobFilter, Resume } from '../../shared/ipc'
import { invoke } from '../lib/ipc'

export interface JobsState {
  jobs: Job[]
  resumes: Resume[]
  filter: JobFilter
  loading: boolean
  error: string | null
  load(): Promise<void>
  reloadJobs(): Promise<void>
  setFilter(patch: Partial<JobFilter>): Promise<void>
  toggleSaved(job: Job): Promise<void>
  hideJob(job: Job): Promise<void>
  setDefaultResume(id: number): Promise<void>
  reset(): void
}

const initialState = {
  jobs: [] as Job[],
  resumes: [] as Resume[],
  filter: {} as JobFilter,
  loading: false,
  error: null as string | null
}

function normalizeFilter(filter: JobFilter): JobFilter {
  const normalized: JobFilter = {}

  const query = filter.query?.trim()
  if (query) normalized.query = query

  const location = filter.location?.trim()
  if (location) normalized.location = location

  const sources = [...new Set((filter.sources ?? []).map((source) => source.trim()))].filter(
    Boolean
  )
  if (sources.length > 0) normalized.sources = sources

  if (filter.jobType) normalized.jobType = filter.jobType
  if (filter.savedOnly) normalized.savedOnly = true
  if (filter.includeHidden) normalized.includeHidden = true
  if (filter.minMatch !== undefined && filter.minMatch > 0) {
    normalized.minMatch = filter.minMatch
  }

  return normalized
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export const useJobsStore = create<JobsState>()((set, get) => ({
  ...initialState,

  async load() {
    set({ loading: true, error: null })
    try {
      const filter = normalizeFilter(get().filter)
      const [jobs, resumes] = await Promise.all([
        invoke('jobs:query', filter),
        invoke('resumes:list', {})
      ])
      set({ jobs, resumes, filter, loading: false, error: null })
    } catch (error) {
      set({ loading: false, error: errorMessage(error) })
    }
  },

  async reloadJobs() {
    set({ loading: true, error: null })
    try {
      const jobs = await invoke('jobs:query', normalizeFilter(get().filter))
      set({ jobs, loading: false, error: null })
    } catch (error) {
      set({ loading: false, error: errorMessage(error) })
    }
  },

  async setFilter(patch) {
    const filter = normalizeFilter({ ...get().filter, ...patch })
    set({ filter })
    await get().reloadJobs()
  },

  async toggleSaved(job) {
    const saved = job.savedAt === null
    await invoke('jobs:save', { id: job.id, saved })
    const savedAt = saved ? new Date().toISOString() : null
    set((state) => ({
      jobs: state.jobs.map((item) =>
        item.id === job.id ? { ...item, savedAt } : item
      )
    }))
  },

  async hideJob(job) {
    await invoke('jobs:hide', { id: job.id, hidden: true })
    set((state) => ({
      jobs: state.filter.includeHidden
        ? state.jobs.map((item) =>
            item.id === job.id
              ? { ...item, hiddenAt: new Date().toISOString() }
              : item
          )
        : state.jobs.filter((item) => item.id !== job.id)
    }))
  },

  async setDefaultResume(id) {
    await invoke('resumes:setDefault', { id })
    await get().load()
  },

  reset() {
    set({ ...initialState, jobs: [], resumes: [] })
  }
}))
