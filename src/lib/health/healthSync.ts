import type { RunActivity } from '../running/activityRecord'
import type { StrengthSession } from '../../types'
import { findDuplicateRun, buildImportedRun, type ExistingRun } from '../running/files/importRun'
import type { ActivityStreamV1 } from '../running/streamCodec'
import { TrakioHealthConnect, type HcStatus, type HealthRunEvent, type HealthStrengthEvent, type TrakioHealthConnectPlugin } from '../native/healthConnect'
import { buildHealthWrite, buildStrengthHealthWrite, hcSessionToImportedRun, hcSourceUid, isOwnSession } from './healthConnectMapping'

// ─── Health Connect sync (M9 write, M10 import; PLAN §3.8) ───────────────────
// Foreground only: after a save/edit/delete, at app open and on "Sync now".
// State is device-local (Health Connect is per device), account-scoped, kept in
// the offline read cache and never in the run itself:
//   links  – per run: pending / synced / pending_delete, the client record ids written
//   settings – export on/off, import-on-open on/off, last import.
// Nothing here can block recording or saving: failures stay pending and retry later.

export interface HealthSettings {
  exportEnabled: boolean
  /** Separate opt-in for strength workouts; never written until this is true. */
  strengthExportEnabled: boolean
  importOnOpen: boolean
  lastImportAtWall: number | null
  lastImport: ImportSummary | null
  /** Why the last automatic or manual import failed, until a later import succeeds. */
  lastImportError: string | null
}

export type LinkStatus = 'pending' | 'synced' | 'pending_delete'

export interface HealthLink {
  status: LinkStatus
  clientRecordIds: string[]
  version: number | null
  /** Why the last attempt didn't finish (permission, stream not on this device, error). */
  problem: 'permission' | 'stream_needed' | 'error' | null
  syncedAtWall: number | null
}

export interface ImportSummary {
  imported: number
  /** Already in Trakio (same Health Connect session imported before). */
  alreadyImported: number
  /** A run that looks the same from another source (e.g. recorded with Trakio too). */
  duplicates: number
  withoutRoute: number
  failed: number
  /** Health Connect had more data than could be read in one pass. */
  truncated?: boolean
}

export interface HealthSyncDeps {
  plugin: TrakioHealthConnectPlugin
  load: <T>(key: string) => Promise<T | null>
  store: <T>(key: string, value: T) => Promise<void>
  loadActivity: (id: string) => Promise<RunActivity | null>
  loadStream: (id: string) => Promise<{ status: 'ready'; stream: ActivityStreamV1 } | { status: 'none' } | { status: 'unavailable' }>
  index: () => Promise<ExistingRun[]>
  saveImported: (activity: RunActivity, stream: ActivityStreamV1 | null) => Promise<void>
  /** Strength sync seams (optional for run-only callers/tests). */
  loadStrengthSession?: (id: string) => Promise<StrengthSession | null>
  indexStrengthSessions?: () => Promise<{ id: string; startedAt: string }[]>
  newId: () => string
  timezone: () => string
  now: () => number
  /** Refreshes run lists after an import. */
  onImported?: () => void
}

const SETTINGS_KEY = 'healthConnect:settings'
const LINKS_KEY = 'healthConnect:links'
const STRENGTH_LINKS_KEY = 'healthConnect:strengthLinks'
export const IMPORT_WINDOW_DAYS = 30
export const STRENGTH_RECENT_DAYS = 30
const DEFAULT_SETTINGS: HealthSettings = {
  exportEnabled: false, strengthExportEnabled: false, importOnOpen: false,
  lastImportAtWall: null, lastImport: null, lastImportError: null,
}

export const WRITE_PERMISSIONS = ['exercise_write', 'route_write', 'distance_write', 'speed_write', 'heart_rate_write', 'elevation_write'] as const
export const READ_PERMISSIONS = ['exercise_read', 'route_read', 'distance_read', 'speed_read', 'heart_rate_read', 'elevation_read', 'calories_read', 'cadence_read'] as const

export const canWrite = (s: HcStatus | null) =>
  !!s && s.availability === 'available' && WRITE_PERMISSIONS.every(p => s.granted.includes(p))
export const canRead = (s: HcStatus | null) =>
  !!s && s.availability === 'available' && READ_PERMISSIONS.every(p => s.granted.includes(p))
/** Strength sessions only need exercise write permission. */
export const canWriteStrength = (s: HcStatus | null) =>
  !!s && s.availability === 'available' && s.granted.includes('exercise_write')

function isPermissionError(error: unknown): boolean {
  if (typeof error === 'string') return /permission/i.test(error)
  if (!error || typeof error !== 'object') return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  if (typeof code === 'string' && code.toUpperCase() === 'PERMISSION') return true
  return typeof message === 'string' && /permission/i.test(message)
}

export function createHealthSync(deps: HealthSyncDeps) {
  let processing: Promise<void> | null = null
  let rerunRequested = false
  let linkLock: Promise<void> = Promise.resolve()
  let strengthLinkLock: Promise<void> = Promise.resolve()
  let settingsLock: Promise<void> = Promise.resolve()

  function withLock<T>(current: Promise<void>, fn: () => Promise<T>, set: (next: Promise<void>) => void): Promise<T> {
    const result = current.then(() => fn(), () => fn())
    set(result.then(() => undefined, () => undefined))
    return result
  }

  const withLinkLock = <T,>(fn: () => Promise<T>) => withLock(linkLock, fn, next => { linkLock = next })
  const withStrengthLinkLock = <T,>(fn: () => Promise<T>) => withLock(strengthLinkLock, fn, next => { strengthLinkLock = next })
  const withSettingsLock = <T,>(fn: () => Promise<T>) => withLock(settingsLock, fn, next => { settingsLock = next })

  const settings = async (): Promise<HealthSettings> => ({ ...DEFAULT_SETTINGS, ...((await deps.load<HealthSettings>(SETTINGS_KEY)) ?? {}) })
  const links = async (): Promise<Record<string, HealthLink>> => (await deps.load<Record<string, HealthLink>>(LINKS_KEY)) ?? {}
  const saveLinks = (value: Record<string, HealthLink>) => deps.store(LINKS_KEY, value)
  const strengthLinks = async (): Promise<Record<string, HealthLink>> =>
    (await deps.load<Record<string, HealthLink>>(STRENGTH_LINKS_KEY)) ?? {}
  const saveStrengthLinks = (value: Record<string, HealthLink>) => deps.store(STRENGTH_LINKS_KEY, value)

  function updateLinks<T>(fn: (all: Record<string, HealthLink>) => T | Promise<T>): Promise<T> {
    return withLinkLock(async () => {
      const all = await links()
      const result = await fn(all)
      await saveLinks(all)
      return result
    })
  }

  function setLink(id: string, patch: Partial<HealthLink> | null): Promise<void> {
    return updateLinks(all => {
      if (patch === null) delete all[id]
      else {
        const base: HealthLink = all[id] ?? { status: 'pending', clientRecordIds: [], version: null, problem: null, syncedAtWall: null }
        all[id] = { ...base, ...patch }
      }
    })
  }

  function updateStrengthLinks<T>(fn: (all: Record<string, HealthLink>) => T | Promise<T>): Promise<T> {
    return withStrengthLinkLock(async () => {
      const all = await strengthLinks()
      const result = await fn(all)
      await saveStrengthLinks(all)
      return result
    })
  }

  function setStrengthLink(id: string, patch: Partial<HealthLink> | null): Promise<void> {
    return updateStrengthLinks(all => {
      if (patch === null) delete all[id]
      else {
        const base: HealthLink = all[id] ?? { status: 'pending', clientRecordIds: [], version: null, problem: null, syncedAtWall: null }
        all[id] = { ...base, ...patch }
      }
    })
  }

  function updateExistingStrengthLink(id: string, patch: Partial<HealthLink> | null): Promise<void> {
    return updateStrengthLinks(all => {
      if (patch === null) { delete all[id]; return }
      const base = all[id]
      if (base) all[id] = { ...base, ...patch }
    })
  }

  /** Updates an existing link without resurrecting one removed while the queue was working. */
  function updateExistingLink(id: string, patch: Partial<HealthLink> | null): Promise<void> {
    return updateLinks(all => {
      if (patch === null) { delete all[id]; return }
      const base = all[id]
      if (base) all[id] = { ...base, ...patch }
    })
  }

  async function status(): Promise<HcStatus | null> {
    try { return await deps.plugin.getStatus() } catch { return null }
  }

  async function recordImportFailure(error: unknown): Promise<void> {
    const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Import failed.'
    const message = raw.trim().slice(0, 200) || 'Import failed.'
    try {
      await withSettingsLock(async () => {
        const s = await settings()
        await deps.store(SETTINGS_KEY, { ...s, lastImportAtWall: deps.now(), lastImportError: message })
      })
    } catch {
      // Storage is unavailable; there is nowhere else to keep the failure status.
    }
  }

  async function processOnce(): Promise<void> {
    const hc = await status()
    const all = await links()
    for (const [id, link] of Object.entries(all)) {
      if (link.status === 'synced') continue
      if (!canWrite(hc)) {
        await updateExistingLink(id, { problem: 'permission' })
        continue
      }
      try {
        if (link.status === 'pending_delete') {
          if (link.clientRecordIds.length) await deps.plugin.deleteRun({ clientRecordIds: link.clientRecordIds })
          await updateExistingLink(id, null)
          continue
        }
        if (!(await settings()).exportEnabled) continue
        const activity = await deps.loadActivity(id)
        if (!activity) { await updateExistingLink(id, null); continue }
        const res = await deps.loadStream(id)
        const plan = buildHealthWrite(activity, res.status === 'ready' ? res.stream : null)
        if (!plan.ok) {
          if (plan.reason === 'stream_needed') await updateExistingLink(id, { problem: 'stream_needed' })
          else await updateExistingLink(id, null)
          continue
        }
        // Re-check right before the write in case the user turned export off mid-run.
        if (!(await settings()).exportEnabled) continue
        await deps.plugin.writeRun({ payload: plan.payload })
        // Records left over from an earlier version (e.g. fewer heart-rate chunks now).
        const stale = link.clientRecordIds.filter(c => !plan.clientRecordIds.includes(c))
        if (stale.length) await deps.plugin.deleteRun({ clientRecordIds: stale }).catch(() => undefined)
        await updateLinks(current => {
          const latest = current[id]
          if (!latest) return
          if (latest.status === 'pending_delete') {
            current[id] = { ...latest, clientRecordIds: plan.clientRecordIds, problem: null }
            return
          }
          current[id] = {
            ...latest,
            status: 'synced',
            clientRecordIds: plan.clientRecordIds,
            version: plan.payload.version,
            problem: null,
            syncedAtWall: deps.now(),
          }
        })
      } catch (error) {
        await updateExistingLink(id, { problem: isPermissionError(error) ? 'permission' : 'error' })
      }
    }
  }

  async function processStrengthOnce(): Promise<void> {
    const hc = await status()
    const all = await strengthLinks()
    for (const [id, link] of Object.entries(all)) {
      if (link.status === 'synced') continue
      if (!canWriteStrength(hc)) {
        await updateExistingStrengthLink(id, { problem: 'permission' })
        continue
      }
      try {
        if (link.status === 'pending_delete') {
          if (link.clientRecordIds.length) await deps.plugin.deleteRun({ clientRecordIds: link.clientRecordIds })
          await updateExistingStrengthLink(id, null)
          continue
        }
        if (!(await settings()).strengthExportEnabled) continue
        const session = (await deps.loadStrengthSession?.(id)) ?? null
        if (!session) { await updateExistingStrengthLink(id, null); continue }
        const plan = buildStrengthHealthWrite(session)
        if (!plan.ok) { await updateExistingStrengthLink(id, null); continue }
        // Re-check right before the write in case the user turned strength export off mid-pass.
        if (!(await settings()).strengthExportEnabled) continue
        await deps.plugin.writeStrengthWorkout({ payload: plan.payload })
        const stale = link.clientRecordIds.filter(c => !plan.clientRecordIds.includes(c))
        if (stale.length) await deps.plugin.deleteRun({ clientRecordIds: stale }).catch(() => undefined)
        await updateStrengthLinks(current => {
          const latest = current[id]
          if (!latest) return
          if (latest.status === 'pending_delete') {
            current[id] = { ...latest, clientRecordIds: plan.clientRecordIds, problem: null }
            return
          }
          current[id] = {
            ...latest,
            status: 'synced',
            clientRecordIds: plan.clientRecordIds,
            version: plan.payload.version,
            problem: null,
            syncedAtWall: deps.now(),
          }
        })
      } catch (error) {
        await updateExistingStrengthLink(id, { problem: isPermissionError(error) ? 'permission' : 'error' })
      }
    }
  }

  /** Sends pending runs and deletes, one at a time. Safe to call often. */
  function processQueue(): Promise<void> {
    if (processing) {
      // New work arrived while a pass is running; make sure the loop runs again.
      rerunRequested = true
      return processing
    }
    const run = (async () => {
      try {
        do {
          rerunRequested = false
          await processOnce()
          await processStrengthOnce()
        } while (rerunRequested)
      } finally {
        processing = null
      }
    })()
    processing = run
    return run
  }

  async function onRunEvent(event: HealthRunEvent): Promise<void> {
    if (event.kind === 'deleted') {
      let changed = false
      await updateLinks(all => {
        const existing = all[event.activityId]
        if (!existing) return
        changed = true
        if (existing.status !== 'synced' && existing.clientRecordIds.length === 0) delete all[event.activityId]
        else all[event.activityId] = { ...existing, status: 'pending_delete' }
      })
      if (!changed) return
    } else {
      const s = await settings()
      if (!s.exportEnabled) return
      const activity = await deps.loadActivity(event.activityId)
      if (!activity || activity.source !== 'phone') return
      await setLink(event.activityId, { status: 'pending', problem: null })
    }
    await processQueue()
  }

  /** Queues every Trakio-recorded run since `sinceWall` (when export is first turned on). */
  async function queueRecent(sinceWall: number): Promise<number> {
    const existing = await links()
    const candidates: string[] = []
    for (const run of await deps.index()) {
      if (Date.parse(run.startedAt) < sinceWall || existing[run.id]) continue
      const activity = await deps.loadActivity(run.id)
      if (!activity || activity.source !== 'phone') continue
      candidates.push(run.id)
    }
    if (!candidates.length) return 0
    return updateLinks(all => {
      let n = 0
      for (const id of candidates) {
        if (all[id]) continue
        all[id] = { status: 'pending', clientRecordIds: [], version: null, problem: null, syncedAtWall: null }
        n++
      }
      return n
    })
  }

  /** Called after a strength session is saved, edited or deleted. */
  async function onStrengthEvent(event: HealthStrengthEvent): Promise<void> {
    if (event.kind === 'deleted') {
      let changed = false
      await updateStrengthLinks(all => {
        const existing = all[event.sessionId]
        if (!existing) return
        changed = true
        if (existing.status !== 'synced' && existing.clientRecordIds.length === 0) delete all[event.sessionId]
        else all[event.sessionId] = { ...existing, status: 'pending_delete' }
      })
      if (!changed) return
    } else {
      const s = await settings()
      if (!s.strengthExportEnabled) return
      const session = (await deps.loadStrengthSession?.(event.sessionId)) ?? null
      if (!session) return
      if (!buildStrengthHealthWrite(session).ok) return
      await setStrengthLink(event.sessionId, { status: 'pending', problem: null })
    }
    await processQueue()
  }

  /** Queues completed Trakio strength sessions since `sinceWall` (when export is first turned on). */
  async function queueRecentStrength(sinceWall: number): Promise<number> {
    if (!deps.indexStrengthSessions) return 0
    const existing = await strengthLinks()
    const candidates: string[] = []
    for (const summary of await deps.indexStrengthSessions()) {
      if (Date.parse(summary.startedAt) < sinceWall || existing[summary.id]) continue
      const session = (await deps.loadStrengthSession?.(summary.id)) ?? null
      if (!session || !buildStrengthHealthWrite(session).ok) continue
      candidates.push(summary.id)
    }
    if (!candidates.length) return 0
    return updateStrengthLinks(all => {
      let n = 0
      for (const id of candidates) {
        if (all[id]) continue
        all[id] = { status: 'pending', clientRecordIds: [], version: null, problem: null, syncedAtWall: null }
        n++
      }
      return n
    })
  }

  async function importSessions(days = IMPORT_WINDOW_DAYS): Promise<ImportSummary> {
    const summary: ImportSummary = { imported: 0, alreadyImported: 0, duplicates: 0, withoutRoute: 0, failed: 0 }
    try {
      if (!canRead(await status())) throw new Error('Allow Trakio to read runs and their data from Health Connect first.')
      const end = deps.now()
      const { sessions, truncated } = await deps.plugin.readSessions({ startMs: end - days * 86_400_000, endMs: end })
      if (truncated) summary.truncated = true
      const existing = await deps.index()
      for (const raw of sessions) {
        if (isOwnSession(raw)) continue
        const uid = hcSourceUid(raw.id)
        if (existing.some(r => r.sourceUid === uid)) { summary.alreadyImported++; continue }
        try {
          const preview = buildImportedRun(hcSessionToImportedRun(raw), {
            id: deps.newId(), timezone: deps.timezone(), sourceUid: uid, fileName: raw.title ?? 'Run', source: 'health_connect', nowMs: deps.now(),
          })
          const match = findDuplicateRun(preview.activity, existing)
          if (match) { summary.duplicates++; continue }
          await deps.saveImported(preview.activity, preview.stream)
          existing.push({ id: preview.activity.id, title: preview.activity.title, startedAt: preview.activity.startedAt, distanceM: preview.activity.distanceM, movingS: preview.activity.movingS, sourceUid: uid })
          summary.imported++
          if (!preview.activity.hasRoute) summary.withoutRoute++
        } catch {
          summary.failed++
        }
      }
      await withSettingsLock(async () => {
        const s = await settings()
        await deps.store(SETTINGS_KEY, { ...s, lastImportAtWall: end, lastImport: summary, lastImportError: null })
      })
      if (summary.imported > 0) deps.onImported?.()
      return summary
    } catch (error) {
      await recordImportFailure(error)
      throw error
    }
  }

  return {
    settings,
    async updateSettings(patch: Partial<HealthSettings>): Promise<HealthSettings> {
      const { before, next } = await withSettingsLock(async () => {
        const before = await settings()
        const next = { ...before, ...patch }
        await deps.store(SETTINGS_KEY, next)
        return { before, next }
      })
      if (patch.exportEnabled && !before.exportEnabled) {
        await queueRecent(deps.now() - IMPORT_WINDOW_DAYS * 86_400_000)
        void processQueue().catch(() => undefined)
      }
      if (patch.strengthExportEnabled && !before.strengthExportEnabled) {
        await queueRecentStrength(deps.now() - STRENGTH_RECENT_DAYS * 86_400_000)
        void processQueue().catch(() => undefined)
      }
      return next
    },
    status,
    link: async (id: string): Promise<HealthLink | null> => (await links())[id] ?? null,
    strengthLink: async (id: string): Promise<HealthLink | null> => (await strengthLinks())[id] ?? null,
    onRunEvent,
    onStrengthEvent,
    processQueue,
    importSessions,
    async onAppOpen(): Promise<void> {
      await processQueue()
      const s = await settings()
      const hc = await status()
      if (s.importOnOpen && canRead(hc)) {
        try {
          await importSessions()
        } catch {
          // The failure is stored in settings.lastImportError by importSessions.
        }
      }
    },
  }
}

export type HealthSync = ReturnType<typeof createHealthSync>

let instance: HealthSync | null = null

/** The app's instance, wired to the real plugin and stores (Android only; loaded lazily). */
export function defaultHealthSync(): HealthSync {
  if (instance) return instance
  const lazy = <T>(f: () => Promise<T>) => f
  const getUser = lazy(async () => (await import('../auth')).getAuthUserId())
  instance = createHealthSync({
    plugin: TrakioHealthConnect,
    load: async <T>(key: string) => { const { getCachedValue } = await import('../offline/readCache'); return getCachedValue<T>(await getUser(), key) },
    store: async <T>(key: string, value: T) => { const { setCachedValue } = await import('../offline/readCache'); await setCachedValue(await getUser(), key, value) },
    loadActivity: async id => (await import('../runActivities')).loadRunActivity(id),
    loadStream: async id => (await import('../runActivities')).loadRunActivityStream(id),
    index: async () => (await import('../runActivities')).loadRunActivityIndex(),
    saveImported: async (activity, stream) => { await (await import('../runActivities')).saveRunActivity({ activity, stream }) },
    loadStrengthSession: async id => (await import('../strengthSessions')).loadStrengthSession(id),
    indexStrengthSessions: async () => (await (await import('../strengthSessions')).loadStrengthSessions())
      .map(session => ({ id: session.id, startedAt: session.startedAt })),
    newId: () => crypto.randomUUID(),
    timezone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    now: () => Date.now(),
    onImported: () => { window.dispatchEvent(new Event('trakio:health-imported')) },
  })
  return instance
}

/** Forget the instance (sign-out: its stores are per account). */
export function resetHealthSync(): void {
  instance = null
}
