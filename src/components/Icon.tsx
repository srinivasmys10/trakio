import type { CSSProperties } from 'react'

// ─── Trakio icon set ─────────────────────────────────────────────────────────
// One consistent 24px outline family replaces emoji in navigation and controls.
// Icons are decorative by default (aria-hidden); pass a title when standalone.

export type IconName =
  | 'route' | 'workout' | 'running' | 'walk' | 'features' | 'record' | 'plans'
  | 'plus' | 'import' | 'heart' | 'calendar' | 'chevron-left' | 'chevron-right'
  | 'chevron-down' | 'chevron-up' | 'arrow-left' | 'edit' | 'trash' | 'sun'
  | 'moon' | 'modes' | 'user' | 'check' | 'close' | 'play' | 'pause' | 'stop'
  | 'share' | 'download' | 'flag' | 'map' | 'clock' | 'help' | 'spark' | 'search'
  | 'filter' | 'swap' | 'alert' | 'camera' | 'image' | 'eye-off' | 'info' | 'copy'
  | 'shuffle' | 'target' | 'repeat' | 'arrow-right' | 'minus' | 'refresh' | 'cloud-off'
  | 'settings' | 'fullscreen' | 'fullscreen-exit'

const PATHS: Record<IconName, React.ReactNode> = {
  route: (
    <>
      <circle cx="5" cy="18" r="2.2" />
      <circle cx="19" cy="6" r="2.2" />
      <path d="M7.2 18h3.3a3 3 0 0 0 3-3v-1.5a3 3 0 0 0-3-3H10a3 3 0 0 1-3-3V6h9.8" />
    </>
  ),
  workout: (
    <>
      <path d="M4 9v6M20 9v6M7 7v10M17 7v10M7 12h10" />
    </>
  ),
  running: (
    <>
      <circle cx="14.5" cy="4.5" r="1.8" />
      <path d="M9 8.5 12.5 7l2.6 2.8 3.4 1M12.8 8l-2 5 4 2.2 1.2 4.3M10.8 13l-3 3.2-3 .8" />
    </>
  ),
  walk: (
    <>
      <circle cx="13.5" cy="4.5" r="1.8" />
      <path d="M12.5 8l1.5 5-2.5 3.2V21M14 13l3 3 1 4.5M13.2 8.8 9 10.5l-1.5 3.5M11.5 16l-3 1.5" />
    </>
  ),
  features: (
    <>
      <path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9L12 3.5Z" />
      <path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
    </>
  ),
  record: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none" />
    </>
  ),
  plans: (
    <>
      <path d="M6 4.5h12a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5Z" />
      <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  import: (
    <>
      <path d="M12 15V4M8 8l4-4 4 4M5 14.5v3A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5v-3" />
    </>
  ),
  heart: (
    <path d="M12 20s-7.5-4.4-7.5-9.4A4.1 4.1 0 0 1 12 8.2a4.1 4.1 0 0 1 7.5 2.4C19.5 15.6 12 20 12 20Z" />
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  'chevron-left': <path d="M14.5 6 8.5 12l6 6" />,
  'chevron-right': <path d="M9.5 6l6 6-6 6" />,
  'chevron-down': <path d="M6 9.5l6 6 6-6" />,
  'chevron-up': <path d="M6 14.5l6-6 6 6" />,
  'arrow-left': <path d="M19 12H5M11 6l-6 6 6 6" />,
  edit: (
    <>
      <path d="M4.5 19.5h4l10-10a2.1 2.1 0 0 0-3-3l-10 10v3Z" />
      <path d="M13.5 7.5l3 3" />
    </>
  ),
  trash: (
    <>
      <path d="M5 7h14M9.5 7V4.8h5V7M7 7l.8 12.2h8.4L17 7M10.2 10.5v5M13.8 10.5v5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
    </>
  ),
  moon: <path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z" />,
  modes: (
    <>
      <path d="M5 7h14M5 12h14M5 17h14" />
      <circle cx="9" cy="7" r="1.8" fill="var(--bg, #0A1210)" />
      <circle cx="15" cy="12" r="1.8" fill="var(--bg, #0A1210)" />
      <circle cx="8" cy="17" r="1.8" fill="var(--bg, #0A1210)" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  check: <path d="M5 12.5l4.4 4.4L19 7.3" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  play: <path d="M8 5.2v13.6L19 12 8 5.2Z" fill="currentColor" />,
  pause: (
    <>
      <rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
  share: (
    <>
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="M8.2 10.8l7.6-4M8.2 13.2l7.6 4" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M8 11l4 4 4-4M5 20h14" />
    </>
  ),
  flag: (
    <>
      <path d="M6 21V4M6 5h11l-2.2 3.5L17 12H6" />
    </>
  ),
  map: (
    <>
      <path d="M4 6.5 9 4l6 2.5L20 4v13.5L15 20l-6-2.5L4 20V6.5ZM9 4v13.5M15 6.5V20" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9.5A2.4 2.4 0 1 1 12 12.4V14M12 17.2v.2" />
    </>
  ),
  spark: <path d="M12 3.5l2.1 5.9 5.9 2.1-5.9 2.1L12 19.5l-2.1-5.9L4 11.5l5.9-2.1L12 3.5Z" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6" />
      <path d="M15.3 15.3 20 20" />
    </>
  ),
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  alert: (
    <>
      <path d="M12 4.2 21 19.5H3L12 4.2Z" />
      <path d="M12 10v4.2M12 16.7v.2" />
    </>
  ),
  camera: (
    <>
      <path d="M4.5 8.5h3l1.6-2.3h5.8l1.6 2.3h3A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-8a1.5 1.5 0 0 1 1.5-1.5Z" />
      <circle cx="12" cy="13.6" r="3.4" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <circle cx="8.6" cy="9.6" r="1.5" />
      <path d="M4 16.5l4.6-4.3 3.4 3.2 2.6-2.3 4.8 4.4" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M3.5 12s3.2-5.5 8.5-5.5c1.9 0 3.6.6 5 1.5M20.5 12s-3.2 5.5-8.5 5.5c-1.9 0-3.6-.6-5-1.5" />
      <path d="M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4M4 4l16 16" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8v.2" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.2" />
      <path d="M15.5 8.5V6.8a1.8 1.8 0 0 0-1.8-1.8H6.8A1.8 1.8 0 0 0 5 6.8v6.9a1.8 1.8 0 0 0 1.8 1.8h1.7" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3.2c1.1 0 2.1.5 2.7 1.5l4.2 7c.6 1 1.6 1.5 2.7 1.5H20M4 17h3.2c1.1 0 2.1-.5 2.7-1.5l.7-1.2M13.4 9.7l.7-1.2C14.7 7.5 15.7 7 16.8 7H20" />
      <path d="M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </>
  ),
  repeat: (
    <>
      <path d="M5 11V9.5A2.5 2.5 0 0 1 7.5 7H19l-2.5-2.5M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5l2.5 2.5" />
    </>
  ),
  'arrow-right': <path d="M5 12h14M13 6l6 6-6 6" />,
  minus: <path d="M5 12h14" />,
  refresh: (
    <>
      <path d="M20 12a8 8 0 0 1-13.7 5.6M4 12a8 8 0 0 1 13.7-5.6" />
      <path d="M17.8 2.8v4.2h-4.2M6.2 21.2V17h4.2" />
    </>
  ),
  'cloud-off': (
    <>
      <path d="M7.5 18.5h9.2a4 4 0 0 0 2.3-6.7M14.6 7.8A5 5 0 0 0 5.5 10.7 3.9 3.9 0 0 0 6.8 18" />
      <path d="M4 4l16 16" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 14.6a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08A1.7 1.7 0 0 0 10 4.59V4a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" />
    </>
  ),
  fullscreen: <path d="M8.5 4H5a1 1 0 0 0-1 1v3.5M15.5 4H19a1 1 0 0 1 1 1v3.5M8.5 20H5a1 1 0 0 1-1-1v-3.5M15.5 20H19a1 1 0 0 0 1-1v-3.5" />,
  'fullscreen-exit': <path d="M4 8.5h3.5a1 1 0 0 0 1-1V4M20 8.5h-3.5a1 1 0 0 1-1-1V4M4 15.5h3.5a1 1 0 0 1 1 1V20M20 15.5h-3.5a1 1 0 0 0-1 1V20" />,

  swap: <path d="M7 7h11l-3-3M17 17H6l3 3" />,
}

export interface IconProps {
  name: IconName
  size?: number
  className?: string
  style?: CSSProperties
  /** Accessible label; omitting it marks the icon aria-hidden. */
  label?: string
}

export default function Icon({ name, size = 20, className, style, label }: IconProps) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
    >
      {label ? <title>{label}</title> : null}
      {PATHS[name]}
    </svg>
  )
}
