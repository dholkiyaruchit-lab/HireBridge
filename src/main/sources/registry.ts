import type { JobSource } from './types'

export interface SourceRegistry {
  register(source: JobSource): void
  get(id: string): JobSource | undefined
  list(): JobSource[]
}

export function createSourceRegistry(sources: JobSource[] = []): SourceRegistry {
  const byId = new Map<string, JobSource>()
  for (const source of sources) byId.set(source.id, source)

  return {
    register(source) {
      byId.set(source.id, source)
    },
    get(id) {
      return byId.get(id)
    },
    list() {
      return [...byId.values()]
    }
  }
}
