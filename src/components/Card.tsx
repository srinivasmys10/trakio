import type { CardProps } from '../types'

export default function Card({ children, style = {}, accent }: CardProps) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: `1px solid ${accent ? `color-mix(in srgb, ${accent} 35%, transparent)` : 'var(--border)'}`,
        borderRadius: 24,
        padding: 18,
        marginBottom: 14,
        ...style,
      }}
    >
      {children}
    </div>
  )
}
