// ─── Body diagram ─────────────────────────────────────────────────────────────
// A small geometric front/back mannequin that highlights the exercise's
// impacted muscle areas. Primary = first impact area, Secondary = the rest.

function canonicalArea(raw: string): string {
  const a = raw.toLowerCase().trim()
  if (a.includes('delt') || a.includes('shoulder'))     return 'shoulders'
  if (a.includes('chest') || a.includes('pec'))         return 'chest'
  if (a.includes('tricep'))                             return 'triceps'
  if (a.includes('bicep'))                              return 'biceps'
  if (a.includes('forearm'))                            return 'forearms'
  if (a.includes('quad'))                               return 'quads'
  if (a.includes('hamstring'))                          return 'hamstrings'
  if (a.includes('glute'))                              return 'glutes'
  if (a.includes('calf') || a.includes('calves'))       return 'calves'
  if (a.includes('trap'))                               return 'traps'
  if (a.includes('lat'))                                return 'lats'
  if (a.includes('lower back'))                         return 'lower back'
  if (a.includes('upper back'))                         return 'upper back'
  if (a.includes('back'))                               return 'back'
  if (a.includes('oblique'))                            return 'obliques'
  if (a.includes('hip flexor'))                         return 'hip flexors'
  if (a.includes('ab') || a.includes('core'))           return 'core'
  return a
}

function titleCase(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
}

interface BodyDiagramProps {
  areas: string[]
}

export default function BodyDiagram({ areas }: BodyDiagramProps) {
  const primaryArea   = areas[0]?.trim() ?? ''
  const secondaryList = areas.slice(1).map(a => a.trim()).filter(Boolean)

  const primaryKey    = primaryArea ? canonicalArea(primaryArea) : ''
  const secondaryKeys = new Set(secondaryList.map(canonicalArea))

  const fillFor = (region: string): string | null => {
    if (region === primaryKey) return 'var(--amber)'
    if (secondaryKeys.has(region)) return 'var(--green)'
    return null
  }

  const overlay = (region: string, shape: React.ReactNode) => {
    const fill = fillFor(region)
    if (!fill) return null
    const isPrimary = region === primaryKey
    return (
      <g key={region} fill={fill} fillOpacity={isPrimary ? 0.92 : 0.62}>
        {shape}
      </g>
    )
  }

  const baseBody = (back = false) => (
    <g fill="var(--bg-track)" stroke="var(--border-input)" strokeWidth={1.2}>
      {/* Head + neck */}
      <circle cx={65} cy={24} r={16} />
      <rect x={58} y={38} width={14} height={12} rx={5} />
      {/* Torso */}
      <path d="M42 54 Q65 44 88 54 L92 82 L84 108 L80 148 Q65 156 50 148 L46 108 L38 82 Z" />
      {/* Shoulders */}
      <circle cx={35} cy={63} r={10} />
      <circle cx={95} cy={63} r={10} />
      {/* Arms */}
      <rect x={20} y={58} width={16} height={48} rx={8} />
      <rect x={94} y={58} width={16} height={48} rx={8} />
      <rect x={21} y={106} width={14} height={48} rx={7} />
      <rect x={95} y={106} width={14} height={48} rx={7} />
      {/* Legs */}
      <rect x={43} y={150} width={21} height={64} rx={10} />
      <rect x={66} y={150} width={21} height={64} rx={10} />
      <rect x={45} y={216} width={17} height={58} rx={8} />
      <rect x={68} y={216} width={17} height={58} rx={8} />
      {/* Feet */}
      <ellipse cx={53.5} cy={280} rx={11} ry={6} />
      <ellipse cx={76.5} cy={280} rx={11} ry={6} />
      {back && <rect x={58} y={62} width={14} height={56} rx={6} fill="none" stroke="var(--border-input)" />}
    </g>
  )

  const ariaLabel = areas.length > 0
    ? `Muscle diagram highlighting ${areas.map(titleCase).join(', ')}`
    : 'Muscle diagram showing front and back of the body'

  return (
    <div>
      <svg
        viewBox="0 0 310 316"
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {/* ── FRONT ── */}
        <g transform="translate(15, 4)">
          {baseBody(false)}
          {/* muscles */}
          {overlay('shoulders', <>
            <circle cx={35} cy={63} r={9} />
            <circle cx={95} cy={63} r={9} />
          </>)}
          {overlay('chest', <>
            <ellipse cx={54} cy={73} rx={10} ry={11} />
            <ellipse cx={76} cy={73} rx={10} ry={11} />
          </>)}
          {overlay('biceps', <>
            <rect x={22} y={66} width={12} height={32} rx={6} />
            <rect x={96} y={66} width={12} height={32} rx={6} />
          </>)}
          {overlay('forearms', <>
            <rect x={22.5} y={108} width={11} height={36} rx={5} />
            <rect x={96.5} y={108} width={11} height={36} rx={5} />
          </>)}
          {overlay('core', <rect x={54} y={98} width={22} height={40} rx={9} />)}
          {overlay('obliques', <>
            <rect x={45} y={102} width={8} height={30} rx={4} />
            <rect x={77} y={102} width={8} height={30} rx={4} />
          </>)}
          {overlay('hip flexors', <>
            <rect x={47} y={144} width={14} height={22} rx={6} />
            <rect x={69} y={144} width={14} height={22} rx={6} />
          </>)}
          {overlay('quads', <>
            <rect x={45} y={158} width={17} height={50} rx={8} />
            <rect x={68} y={158} width={17} height={50} rx={8} />
          </>)}
          {overlay('calves', <>
            <rect x={47} y={222} width={13} height={42} rx={6} />
            <rect x={70} y={222} width={13} height={42} rx={6} />
          </>)}
          <text x={65} y={304} textAnchor="middle" fontSize={11} fill="var(--text-muted)" fontFamily="inherit">Front</text>
        </g>

        {/* ── BACK ── */}
        <g transform="translate(165, 4)">
          {baseBody(true)}
          {/* muscles */}
          {overlay('shoulders', <>
            <circle cx={35} cy={63} r={9} />
            <circle cx={95} cy={63} r={9} />
          </>)}
          {overlay('traps', <rect x={50} y={48} width={30} height={18} rx={8} />)}
          {overlay('upper back', <rect x={46} y={62} width={38} height={36} rx={12} />)}
          {overlay('back', <rect x={46} y={64} width={38} height={36} rx={12} />)}
          {overlay('lats', <>
            <rect x={41} y={80} width={13} height={38} rx={6} />
            <rect x={76} y={80} width={13} height={38} rx={6} />
          </>)}
          {overlay('lower back', <rect x={52} y={104} width={26} height={26} rx={8} />)}
          {overlay('triceps', <>
            <rect x={22} y={66} width={12} height={34} rx={6} />
            <rect x={96} y={66} width={12} height={34} rx={6} />
          </>)}
          {overlay('forearms', <>
            <rect x={22.5} y={108} width={11} height={36} rx={5} />
            <rect x={96.5} y={108} width={11} height={36} rx={5} />
          </>)}
          {overlay('glutes', <>
            <ellipse cx={54} cy={156} rx={11} ry={12} />
            <ellipse cx={76} cy={156} rx={11} ry={12} />
          </>)}
          {overlay('hamstrings', <>
            <rect x={45} y={166} width={17} height={46} rx={8} />
            <rect x={68} y={166} width={17} height={46} rx={8} />
          </>)}
          {overlay('calves', <>
            <rect x={47} y={222} width={13} height={42} rx={6} />
            <rect x={70} y={222} width={13} height={42} rx={6} />
          </>)}
          <text x={65} y={304} textAnchor="middle" fontSize={11} fill="var(--text-muted)" fontFamily="inherit">Back</text>
        </g>
      </svg>

      {/* ── Legend ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 4 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <span aria-hidden="true" style={{ width: 13, height: 13, borderRadius: '50%', background: 'var(--amber)', flexShrink: 0, marginTop: 2 }} />
          <span style={{ fontSize: 13, lineHeight: 1.35, color: 'var(--text-primary)' }}>
            <strong style={{ fontWeight: 700 }}>Primary</strong>{' '}
            <span style={{ color: 'var(--text-secondary)' }}>{primaryArea ? titleCase(primaryArea) : 'Not specified'}</span>
          </span>
        </div>
        {secondaryList.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <span aria-hidden="true" style={{ width: 13, height: 13, borderRadius: '50%', background: 'var(--green)', flexShrink: 0, marginTop: 2 }} />
            <span style={{ fontSize: 13, lineHeight: 1.35, color: 'var(--text-primary)' }}>
              <strong style={{ fontWeight: 700 }}>Secondary</strong>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>{secondaryList.map(titleCase).join(', ')}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
