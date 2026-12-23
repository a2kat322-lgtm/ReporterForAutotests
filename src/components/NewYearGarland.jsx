// Seasonal decoration of the top bar. The SVG is a repeating tile so the lights
// keep their size and spacing on any viewport width.
const TILE_WIDTH = 160
const TILE_HEIGHT = 22
const CABLE = 'M0 3 Q40 19 80 3 Q120 19 160 3'
const BULBS = [
  { x: 20, y: 9, color: 'var(--chart-broken)' },
  { x: 40, y: 11, color: 'var(--chart-failed)' },
  { x: 60, y: 9, color: 'var(--chart-passed)' },
  { x: 100, y: 9, color: 'var(--chart-info)' },
  { x: 120, y: 11, color: 'var(--chart-broken)' },
  { x: 140, y: 9, color: 'var(--chart-failed)' },
]

export default function NewYearGarland() {
  return (
    <div className="new-year-garland" aria-hidden="true">
      <svg width="100%" height={TILE_HEIGHT} focusable="false">
        <defs>
          <pattern id="new-year-garland-tile" width={TILE_WIDTH} height={TILE_HEIGHT} patternUnits="userSpaceOnUse">
            <path d={CABLE} fill="none" stroke="var(--success)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 4.5" opacity=".55" />
            <path d={CABLE} fill="none" stroke="var(--border-strong)" strokeWidth="1" />
            {BULBS.map(({ x, y, color }) => (
              <g key={x} className="new-year-garland-bulb" style={{ color }}>
                <line x1={x} y1={y} x2={x} y2={y + 2} stroke="var(--border-strong)" strokeWidth="1" />
                <circle cx={x} cy={y + 4.2} r="2.2" fill="currentColor" />
                <circle cx={x - 0.7} cy={y + 3.4} r="0.75" fill="var(--primary-contrast)" opacity=".65" />
              </g>
            ))}
          </pattern>
        </defs>
        <rect width="100%" height={TILE_HEIGHT} fill="url(#new-year-garland-tile)" />
      </svg>
    </div>
  )
}
