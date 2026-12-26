// ─── Bluetooth heart-rate straps (M13) ───────────────────────────────────────
// The standard GATT Heart Rate service (0x180D), measurement characteristic
// 0x2A37. Browsers with Web Bluetooth (Chrome on Android/desktop) connect
// here; the Android app connects natively (RunRecorderPlugin), because the
// WebView has no Web Bluetooth.

/** Beats per minute from a Heart Rate Measurement value, or null when it's malformed or zero. */
export function parseHeartRateMeasurement(view: DataView): number | null {
  if (view.byteLength < 2) return null
  const flags = view.getUint8(0)
  const wide = (flags & 0x01) !== 0
  if (wide && view.byteLength < 3) return null
  const bpm = wide ? view.getUint16(1, true) : view.getUint8(1)
  return bpm > 0 && bpm < 255 ? bpm : null
}

export interface HeartRateConnection {
  name: string
  disconnect: () => void
}

interface BluetoothLike {
  requestDevice: (options: unknown) => Promise<{
    name?: string
    gatt?: { connect: () => Promise<{ getPrimaryService: (s: string) => Promise<{ getCharacteristic: (c: string) => Promise<EventTarget & { startNotifications: () => Promise<unknown>; value?: DataView }> }>; disconnect: () => void }> }
    addEventListener: (type: string, fn: () => void) => void
  }>
}

export function hasWebBluetooth(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator
}

/** Asks the browser to pick a strap and streams heart rate to `onBpm` until `disconnect`. */
export async function connectWebHeartRate(onBpm: (bpm: number) => void, onLost: () => void): Promise<HeartRateConnection> {
  const bluetooth = (navigator as unknown as { bluetooth?: BluetoothLike }).bluetooth
  if (!bluetooth) throw new Error('This browser can’t use Bluetooth. Try Chrome.')
  const device = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] })
  if (!device.gatt) throw new Error('That device can’t be connected.')
  const server = await device.gatt.connect()
  const service = await server.getPrimaryService('heart_rate')
  const characteristic = await service.getCharacteristic('heart_rate_measurement')
  characteristic.addEventListener('characteristicvaluechanged', () => {
    const bpm = characteristic.value ? parseHeartRateMeasurement(characteristic.value) : null
    if (bpm !== null) onBpm(bpm)
  })
  device.addEventListener('gattserverdisconnected', onLost)
  await characteristic.startNotifications()
  return { name: device.name ?? 'Heart-rate strap', disconnect: () => server.disconnect() }
}
