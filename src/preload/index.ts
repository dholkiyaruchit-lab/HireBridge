import { contextBridge, ipcRenderer } from 'electron'
import { IPC_INVOKE_CHANNEL } from '../shared/constants'

const api = {
  invoke: (channel: string, payload?: unknown): Promise<unknown> =>
    ipcRenderer.invoke(IPC_INVOKE_CHANNEL, channel, payload)
}

contextBridge.exposeInMainWorld('api', api)

export type HireBridgeApi = typeof api
