import { projectRoutePoint, type RouteGeometry } from './runDetailModel'
import type { ReplayProgress } from './routeReplay'

/**
 * The route drawn from its own coordinates, with no tiles: works offline, on
 * devices without WebGL, and while the map loads. Track segments are separate
 * paths, so a GPS gap is shown as a break, never as a straight line. When a
 * replay progress is supplied, the travelled part and marker are drawn on top.
 */
export default function RouteDiagram({ geometry, label, progress = null }: {
  geometry: RouteGeometry
  label: string
  progress?: ReplayProgress | null
}) {
  const progressPaths = progress
    ? progress.lines
      .filter(line => line.length >= 2)
      .map(line => line.map(([lon, lat], i) => {
        const point = projectRoutePoint(geometry, lat, lon)
        return `${i === 0 ? 'M' : 'L'}${point.x} ${point.y}`
      }).join(' '))
    : []
  const marker = progress?.position
    ? projectRoutePoint(geometry, progress.position[1], progress.position[0])
    : null

  return (
    <svg
      className={progress ? 'rd-route rd-route--replay' : 'rd-route'}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      role="img"
      aria-label={label}
      focusable="false"
    >
      {geometry.paths.map((d, i) => <path key={`c${i}`} className="rd-route__casing" d={d} />)}
      {geometry.paths.map((d, i) => <path key={`l${i}`} className="rd-route__line" d={d} />)}
      {progressPaths.map((d, i) => <path key={`pc${i}`} className="rd-route__progress-casing" d={d} />)}
      {progressPaths.map((d, i) => <path key={`pl${i}`} className="rd-route__progress" d={d} />)}
      <circle className="rd-route__finish" cx={geometry.finish.x} cy={geometry.finish.y} r={7} />
      <circle className="rd-route__start" cx={geometry.start.x} cy={geometry.start.y} r={7} />
      {marker ? (
        <>
          <circle className="rd-route__marker-halo" cx={marker.x} cy={marker.y} r={14} />
          <circle className="rd-route__marker" cx={marker.x} cy={marker.y} r={7} />
        </>
      ) : null}
    </svg>
  )
}
