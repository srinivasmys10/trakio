// Minimal inline icons for the modes (no icon library in this app).
type IconProps = { className?: string; filled?: boolean }

function Svg({ className, children, filled = false }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export const CheckIcon = (p: IconProps) => <Svg {...p}><path d="M4 12.5 9.5 18 20 6" /></Svg>
export const HammerIcon = (p: IconProps) => <Svg {...p}><path d="M14 4l6 6-3 3-6-6zM11 7 3 15l3 3 8-8" /></Svg>
export const RetryIcon = (p: IconProps) => <Svg {...p}><path d="M4 4v6h6" /><path d="M5.5 15a7 7 0 1 0 1.2-7.3L4 10" /></Svg>
export const TrashIcon = (p: IconProps) => <Svg {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Svg>
export const ArrowRightIcon = (p: IconProps) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
export const CalendarIcon = (p: IconProps) => <Svg {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></Svg>
export const SwordsIcon = (p: IconProps) => <Svg {...p}><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" /></Svg>
export const FootprintsIcon = (p: IconProps) => <Svg {...p}><path d="M8 3c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5zM16 9c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5z" /></Svg>
export const TrophyIcon = (p: IconProps) => <Svg {...p}><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4v4h-4z" /></Svg>
export const FlameIcon = (p: IconProps) => <Svg {...p}><path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-3 1-6 1-9z" /></Svg>
export const StarIcon = (p: IconProps) => <Svg {...p}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" /></Svg>
export const ExitIcon = (p: IconProps) => <Svg {...p}><path d="M10 4H5v16h5M15 8l4 4-4 4M9 12h10" /></Svg>
export const SearchIcon = (p: IconProps) => <Svg {...p}><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></Svg>
export const ChevronLeftIcon = (p: IconProps) => <Svg {...p}><path d="m15 5-7 7 7 7" /></Svg>
export const ChevronRightIcon = (p: IconProps) => <Svg {...p}><path d="m9 5 7 7-7 7" /></Svg>
