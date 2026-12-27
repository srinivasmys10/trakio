import type { CardProps } from '../types'

export default function Card({ children, style = {}, accent }: CardProps) {
  return (
    <div
      className="rb-card"
      style={{
        borderColor: accent
          ? `color-mix(in srgb, ${accent} 35%, transparent)`
          : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  )
}
