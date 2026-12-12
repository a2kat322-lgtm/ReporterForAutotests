import { formatPercent } from '../../utils/format'

/** API ratio (`0…1`) as a percent label, cut to hundredths: `0.997159` → `99.71%`. */
export function pct(value) {
  return formatPercent(value, 1)
}

/** Rows a preview table shows before the «Показать все» toggle expands it. */
export const TABLE_PREVIEW_ROWS = 5
