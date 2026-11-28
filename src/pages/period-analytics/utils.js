export function pct(value) {
  return value == null ? '—' : `${Math.round(value * 100)}%`
}

/** Rows a preview table shows before the «Показать все» toggle expands it. */
export const TABLE_PREVIEW_ROWS = 5
