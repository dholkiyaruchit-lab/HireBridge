import type { IpcChannel, IpcRequest, IpcResponse } from '../../shared/ipc'

declare global {
  interface Window {
    api: {
      invoke(channel: string, payload?: unknown): Promise<unknown>
    }
  }
}

export async function invoke<C extends IpcChannel>(
  channel: C,
  payload: IpcRequest<C>
): Promise<IpcResponse<C>> {
  return (await window.api.invoke(channel, payload)) as IpcResponse<C>
}
