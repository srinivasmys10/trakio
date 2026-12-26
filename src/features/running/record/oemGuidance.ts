// ─── Battery settings guidance per phone brand (pure; PLAN M6 T9) ───────────
// Some Android skins stop apps in the background to save battery, even a
// foreground service that is recording. These are the settings to allow
// Trakio to keep running. **Provisional:** written from each skin's current
// menus; confirm or correct every path on a real phone in M6 scenario R6
// (docs/m6-field-testing.md) before release, and record which ones were
// verified in `verified` below.

export type OemFamily = 'samsung' | 'xiaomi' | 'oneplus_oppo' | 'huawei' | 'vivo' | 'google' | 'other'

export interface OemGuidance {
  family: OemFamily
  /** "Samsung", "Xiaomi, Redmi or POCO" … */
  name: string
  steps: string[]
  /** Confirmed on a device in M6 R6. */
  verified: boolean
}

export function oemFamily(manufacturer: string | null | undefined): OemFamily {
  const m = (manufacturer ?? '').toLowerCase()
  if (m.includes('samsung')) return 'samsung'
  if (/xiaomi|redmi|poco/.test(m)) return 'xiaomi'
  if (/oneplus|oppo|realme/.test(m)) return 'oneplus_oppo'
  if (/huawei|honor/.test(m)) return 'huawei'
  if (/vivo|iqoo/.test(m)) return 'vivo'
  if (m.includes('google')) return 'google'
  return 'other'
}

const GUIDES: Record<OemFamily, Omit<OemGuidance, 'family'>> = {
  samsung: {
    name: 'Samsung',
    steps: [
      'Open Settings › Apps › Trakio › Battery and choose “Unrestricted”.',
      'In Settings › Battery › Background usage limits, make sure Trakio isn’t in “Sleeping apps” or “Deep sleeping apps”.',
    ],
    verified: false,
  },
  xiaomi: {
    name: 'Xiaomi, Redmi or POCO',
    steps: [
      'Open Settings › Apps › Manage apps › Trakio › Battery saver and choose “No restrictions”.',
      'In the same screen, turn on “Autostart”.',
      'Open Recents, long-press Trakio and tap the lock so it isn’t cleared.',
    ],
    verified: false,
  },
  oneplus_oppo: {
    name: 'OnePlus, OPPO or realme',
    steps: [
      'Open Settings › Apps › Trakio › Battery usage and turn on “Allow background activity”.',
      'Open Recents and lock Trakio so it isn’t cleared.',
    ],
    verified: false,
  },
  huawei: {
    name: 'Huawei or Honor',
    steps: [
      'Open Settings › Battery › App launch, find Trakio and switch it to “Manage manually”, then allow all three options.',
    ],
    verified: false,
  },
  vivo: {
    name: 'vivo or iQOO',
    steps: [
      'Open Settings › Battery › Background power consumption management, find Trakio and allow high background power use.',
    ],
    verified: false,
  },
  google: {
    name: 'Pixel',
    steps: ['Open Settings › Apps › Trakio › App battery usage and choose “Unrestricted”.'],
    verified: false,
  },
  other: {
    name: 'your phone',
    steps: ['Open Settings › Apps › Trakio › Battery and allow it to run without restrictions (the name varies by phone).'],
    verified: false,
  },
}

export function oemGuidance(manufacturer: string | null | undefined): OemGuidance {
  const family = oemFamily(manufacturer)
  return { family, ...GUIDES[family] }
}

export interface BatteryWarning {
  /** Restricted is serious (the system may stop the run); optimised is a softer hint. */
  severity: 'restricted' | 'optimised'
  title: string
  body: string
  guidance: OemGuidance
}

/** What the record screen says about battery settings before Start, or null when nothing needs doing. */
export function batteryWarning(status: {
  backgroundRestricted?: boolean
  ignoringBatteryOptimizations: boolean
  manufacturer?: string
} | null): BatteryWarning | null {
  if (!status) return null
  const guidance = oemGuidance(status.manufacturer)
  if (status.backgroundRestricted) {
    return {
      severity: 'restricted',
      title: 'Battery setting may stop your run',
      body: 'Trakio’s battery use is set to “Restricted”, so Android can stop the recording once the screen is off. Allow it to run without restrictions before a long run.',
      guidance,
    }
  }
  if (!status.ignoringBatteryOptimizations && guidance.family !== 'google' && guidance.family !== 'other') {
    return {
      severity: 'optimised',
      title: 'Battery saving may stop long runs',
      body: `${guidance.name} phones can close apps in the background to save battery, even while they record. If a run stops early, change these settings:`,
      guidance,
    }
  }
  return null
}
