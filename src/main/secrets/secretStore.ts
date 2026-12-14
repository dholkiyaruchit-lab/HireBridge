export interface SecretStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
  has(key: string): Promise<boolean>
}

export function createMemorySecretStore(
  initial: Record<string, string> = {}
): SecretStore {
  const values = new Map<string, string>(Object.entries(initial))

  return {
    async get(key) {
      return values.get(key) ?? null
    },
    async set(key, value) {
      values.set(key, value)
    },
    async delete(key) {
      values.delete(key)
    },
    async has(key) {
      return values.has(key)
    }
  }
}

/**
 * Windows Credential Manager backend, via the maintained @napi-rs/keyring
 * binding (an N-API drop-in for the archived keytar package). The service
 * name is the namespace; each secret key is the account name.
 */
export function createKeytarSecretStore(service = 'hirebridge'): SecretStore {
  type EntryInstance = {
    getPassword(): string | null
    setPassword(value: string): void
    deleteCredential(): boolean
  }
  type EntryConstructor = new (service: string, username: string) => EntryInstance

  let EntryClass: EntryConstructor | undefined

  async function entry(key: string): Promise<EntryInstance> {
    if (!EntryClass) {
      const mod = await import('@napi-rs/keyring')
      EntryClass = mod.Entry as unknown as EntryConstructor
    }
    return new EntryClass(service, key)
  }

  return {
    async get(key) {
      return (await entry(key)).getPassword()
    },
    async set(key, value) {
      ;(await entry(key)).setPassword(value)
    },
    async delete(key) {
      ;(await entry(key)).deleteCredential()
    },
    async has(key) {
      return (await entry(key)).getPassword() !== null
    }
  }
}
