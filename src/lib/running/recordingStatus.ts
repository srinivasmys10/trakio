// ─── "A run is recording" status for the app shell ───────────────────────────
// Deliberately tiny and dependency-free, so the always-loaded shell can show a
// "Recording — return" pill without pulling the recorder or track engine into
// the initial bundle. The recorder store (features/running/record) writes it.

export interface RecordingStatus {
  active: boolean
  paused: boolean
  startedAtWall: number | null
}

const IDLE: RecordingStatus = { active: false, paused: false, startedAtWall: null }
let status: RecordingStatus = IDLE
const listeners = new Set<() => void>()

export function getRecordingStatus(): RecordingStatus {
  return status
}

export function subscribeRecordingStatus(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setRecordingStatus(next: RecordingStatus): void {
  if (next.active === status.active && next.paused === status.paused && next.startedAtWall === status.startedAtWall) return
  status = next.active ? next : IDLE
  for (const listener of [...listeners]) listener()
}
