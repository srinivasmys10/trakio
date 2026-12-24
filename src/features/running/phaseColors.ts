export interface PhaseColor {
  color:  string
  bg:     string
  border: string
}

const PHASE_COLORS: Record<string, PhaseColor> = {
  'Base':          { color: 'var(--blue)',   bg: 'color-mix(in srgb, var(--blue) 10%, transparent)',   border: 'color-mix(in srgb, var(--blue) 30%, transparent)' },
  'Development':   { color: 'var(--purple)', bg: 'color-mix(in srgb, var(--purple) 10%, transparent)', border: 'color-mix(in srgb, var(--purple) 30%, transparent)' },
  'Peak Training': { color: 'var(--red)',    bg: 'color-mix(in srgb, var(--red) 10%, transparent)',    border: 'color-mix(in srgb, var(--red) 30%, transparent)' },
  'Sharpening':    { color: 'var(--amber)',  bg: 'color-mix(in srgb, var(--amber) 10%, transparent)',  border: 'color-mix(in srgb, var(--amber) 30%, transparent)' },
  'Taper':         { color: 'var(--green)',  bg: 'color-mix(in srgb, var(--green) 10%, transparent)',  border: 'color-mix(in srgb, var(--green) 30%, transparent)' },
  'Race Week':     { color: 'var(--red)',    bg: 'color-mix(in srgb, var(--red) 10%, transparent)',    border: 'color-mix(in srgb, var(--red) 35%, transparent)' },
}

export function phaseColor(phase: string): PhaseColor {
  return PHASE_COLORS[phase] ?? PHASE_COLORS.Base
}
