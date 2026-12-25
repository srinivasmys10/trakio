import { useId } from 'react'
import { chartGeometry, seriesSample, type ChartSeries, type SplitTable } from './runDetailModel'

/** Split pace bars (longer = faster), with the fastest and slowest highlighted. The table below carries the data. */
export function SplitBars({ table }: { table: SplitTable }) {
  return (
    <figure className="rd-bars" aria-label={`Pace per kilometre. ${table.summary}`}>
      <ol className="rd-bars__list" aria-hidden="true">
        {table.rows.map(row => (
          <li key={row.index} className="rd-bars__row">
            <span className="rd-bars__km">{row.label}</span>
            <span className="rd-bars__track">
              <span
                className={['rd-bars__bar', row.isFastest && 'is-fastest', row.isSlowest && 'is-slowest', row.isPartial && 'is-partial'].filter(Boolean).join(' ')}
                style={{ width: `${row.barPct}%` }}
              />
            </span>
            <span className="rd-bars__pace">{row.pace.replace(' /km', '')}</span>
          </li>
        ))}
      </ol>
    </figure>
  )
}

export function SplitsTableView({ table }: { table: SplitTable }) {
  return (
    <div className="rd-table-wrap">
      <table className="rd-table">
        <caption className="sr-only">Splits. {table.summary}</caption>
        <thead>
          <tr>
            <th scope="col">Km</th>
            <th scope="col">Distance</th>
            <th scope="col">Time</th>
            <th scope="col">Pace</th>
            {table.hasElevation ? <th scope="col">Elev.</th> : null}
            {table.hasHeartRate ? <th scope="col">HR</th> : null}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(row => (
            <tr key={row.index} className={row.isFastest ? 'is-fastest' : undefined}>
              <th scope="row">{row.label}{row.isFastest ? <span className="sr-only"> (fastest)</span> : null}</th>
              <td>{row.distance}</td>
              <td>{row.time}</td>
              <td>{row.pace}</td>
              {table.hasElevation ? <td>{row.elevation ?? '—'}</td> : null}
              {table.hasHeartRate ? <td>{row.heartRate ?? '—'}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A line chart along the route's distance, with a small data table for screen readers and keyboard users. */
export function DistanceChart({ series, totalKm }: { series: ChartSeries; totalKm: number }) {
  const geometry = chartGeometry(series, totalKm)
  const titleId = useId()
  const sample = seriesSample(series)
  return (
    <figure className={`rd-chart rd-chart--${series.id}`} aria-labelledby={titleId}>
      <figcaption id={titleId} className="rd-chart__title">
        {series.label} <span>{series.unit}{series.invert ? ' · faster is higher' : ''}</span>
        <span className="sr-only">. {series.summary}</span>
      </figcaption>
      <div className="rd-chart__frame" aria-hidden="true">
        <div className="rd-chart__y">
          {geometry.yLabels.map((label, i) => <span key={i} style={{ top: `${i * 50}%` }}>{label}</span>)}
        </div>
        <svg className="rd-chart__plot" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
          <line className="rd-chart__grid" x1="0" x2="100" y1="50" y2="50" vectorEffect="non-scaling-stroke" />
          {geometry.paths.map((d, i) => <path key={i} className="rd-chart__line" d={d} vectorEffect="non-scaling-stroke" />)}
        </svg>
        <div />
        <div className="rd-chart__x">
          {geometry.xLabels.map(label => <span key={label}>{label}</span>)}
        </div>
      </div>
      <details className="rd-chart__data">
        <summary>Show {series.label.toLowerCase()} data</summary>
        <table className="rd-table">
          <thead><tr><th scope="col">Km</th><th scope="col">{series.label}</th></tr></thead>
          <tbody>{sample.map((row, i) => <tr key={i}><td>{row.km}</td><td>{row.value}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}
