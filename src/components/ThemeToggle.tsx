import type { Theme } from '../types'

interface ThemeToggleProps {
  theme:        Theme
  onToggle:     () => void
}

export default function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      onClick={onToggle}
      title={`Switch to ${next} mode`}
      aria-label={`Switch to ${next} mode`}
      style={{
        background:   'var(--surface)',
        border:       '1px solid var(--border)',
        borderRadius: 999,
        width:        44,
        height:       44,
        display:      'flex',
        alignItems:   'center',
        justifyContent: 'center',
        cursor:       'pointer',
        fontSize:     17,
        transition:   'background 0.2s',
        flexShrink:   0,
      }}
    >
      <span aria-hidden="true" className="emoji">{theme === 'dark' ? '☀️' : '🌙'}</span>
    </button>
  )
}
