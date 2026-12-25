import type { RouteGeometry } from './runDetailModel'

/**
 * The route drawn from its own coordinates, with no tiles: works offline, on
 * devices without WebGL, and while the map loads. Track segments are separate
 * paths, so a GPS gap is shown as a break, never as a straight line.
 */
export default function RouteDiagram({ geometry, label }: { geometry: RouteGeometry; label: string }) {
  return (
    <svg
      className="rd-route"
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      role="img"
      aria-label={label}
      focusable="false"
    >
      {geometry.paths.map((d, i) => <path key={`c${i}`} className="rd-route__casing" d={d} />)}
      {geometry.paths.map((d, i) => <path key={`l${i}`} className="rd-route__line" d={d} />)}
      <circle className="rd-route__finish" cx={geometry.finish.x} cy={geometry.finish.y} r={7} />
      <circle className="rd-route__start" cx={geometry.start.x} cy={geometry.start.y} r={7} />
    </svg>
  )
}
