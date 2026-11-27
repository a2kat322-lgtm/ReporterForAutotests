import { ParetoChart } from '../../../components/charts'

// The chart is a half-size hint above the signature table now: the wrapper keeps
// the SVG at 50 % of the card width so both its dimensions are halved.
export default function ErrorPareto({ data, onSelect }) {
  const chartData = data.map((row, index) => ({ ...row, index: index + 1 }))
  return (
    <div className="signature-pareto">
      <ParetoChart rows={chartData} height={220} onBarClick={(row) => onSelect?.(row.signature)} />
    </div>
  )
}
