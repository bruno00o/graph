import { type ClusterJob, type ClusterResult, resultTransfers, runClusters } from './job'

interface WorkerScope {
  onmessage: ((event: MessageEvent<{ id: number; job: ClusterJob }>) => void) | null
  postMessage(message: { id: number; result: ClusterResult }, transfer: Transferable[]): void
}

const scope = globalThis as unknown as WorkerScope

scope.onmessage = (event) => {
  const { id, job } = event.data
  const result = runClusters(job)
  scope.postMessage({ id, result }, resultTransfers(result))
}
