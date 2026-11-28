import { Button } from 'antd'

/**
 * The "show all / collapse" link under a scrollable table. Tables render every
 * row inside a fixed-height scroll area by default; expanding removes that
 * height limit so the whole list fits the page.
 */
export default function TableMore({ showLabel, hideLabel = 'Свернуть в прокрутку', expanded, onToggle }) {
  return (
    <div className="table-more">
      <Button
        type="link"
        size="small"
        style={{ padding: 0, height: 'auto' }}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        {expanded ? hideLabel : showLabel}
      </Button>
    </div>
  )
}
