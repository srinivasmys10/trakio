export default function AreaHeader({ label, count }: { label: string; count: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '14px 4px 8px' }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)', flexShrink: 0 }} />
      <h3 className="display" style={{ fontSize: 15, color: 'var(--text-primary)', margin: 0, fontWeight: 600 }}>{label}</h3>
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--on-accent)', background: 'var(--text-secondary)', borderRadius: 999, padding: '1px 8px' }}>{count}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  )
}
