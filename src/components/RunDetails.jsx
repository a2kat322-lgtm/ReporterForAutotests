import { useMemo, useState } from 'react'
import { App, Button, Input, Select, Space, Tooltip } from 'antd'
import { updateResultFeedback, updateResultsFeedback } from '../services/dataService'
import { normalizeErrorMessage } from '../utils/errorSignature'

const failureReasons = [
  { value: 'Неисправность АТ', label: 'Неисправность АТ' },
  { value: 'Недоступность контура', label: 'Недоступность контура' },
  { value: 'Дефект', label: 'Дефект' },
  { value: 'Ошибка интеграции', label: 'Ошибка интеграции' },
  { value: 'Ошибка тд', label: 'Ошибка тд' },
  { value: 'Другое', label: 'Другое' },
]

// One slot for every feedback popup: a later save (or an error) replaces the
// previous notice instead of stacking another one.
const feedbackNoticeKey = 'failure-feedback'

/** «у 1 теста», «у 2 тестов» — родительный падеж после «у». */
function testsGenitive(count) {
  const mod10 = count % 10
  const mod100 = count % 100
  return `${count} ${mod10 === 1 && mod100 !== 11 ? 'теста' : 'тестов'}`
}

/**
 * Popup text for a group write: what exactly was written and to how many runs.
 * Both fields are optional, so the summary names only the ones that carry text.
 */
function buildBulkNotice(values, updated) {
  const reason = String(values.failureReason || '').trim()
  const hasComment = Boolean(String(values.failureComment || '').trim())
  const count = testsGenitive(Number(updated) || 0)
  const written = reason && hasComment
    ? `Причина «${reason}» и комментарий сохранены`
    : reason
      ? `Причина «${reason}» сохранена`
      : hasComment
        ? 'Комментарий сохранён'
        : 'Причина и комментарий сохранены'
  return {
    message: 'Результат анализа применён ко всем тестам с аналогичной ошибкой',
    description: `${written} у ${count}.`,
  }
}

/**
 * Failure feedback of one run. With `signatureGroups` (ids of the report runs
 * grouped by normalized error) the form can write the same reason and comment
 * to the whole error group: the button applies the current values right away
 * and keeps applying them while it is pressed.
 */
export function FailureFeedbackFields({ test, reload, signatureGroups, compact = false }) {
  const { notification } = App.useApp()
  const [comment, setComment] = useState(test.failureComment || '')
  const [saving, setSaving] = useState(false)
  const [applyToAll, setApplyToAll] = useState(false)

  // Runs of the report carrying the same normalized error, the current one
  // included — the bulk request writes the same pair to all of them.
  const sameErrorIds = useMemo(() => {
    const text = test.message?.trim()
    if (!text || !signatureGroups?.size) return []
    const ids = signatureGroups.get(normalizeErrorMessage(text)) ?? []
    return test.resultId == null || ids.includes(test.resultId) ? ids : [test.resultId, ...ids]
  }, [signatureGroups, test.message, test.resultId])
  const otherCount = sameErrorIds.filter((id) => id !== test.resultId).length
  const canApplyToAll = otherCount > 0

  async function save(values, bulk = applyToAll) {
    if (!test.resultId) return
    const useBulk = bulk && sameErrorIds.length > 1
    setSaving(true)
    try {
      if (useBulk) {
        const { updated } = await updateResultsFeedback(sameErrorIds, values)
        // The same key replaces the notice on later edits instead of stacking
        // one popup per keystroke.
        notification.success({ key: feedbackNoticeKey, ...buildBulkNotice(values, updated) })
      } else {
        // A single run is saved silently: the form shows the value, and a
        // toast here would duplicate the group notice on an apply-to-all click.
        await updateResultFeedback(test.resultId, values)
      }
      reload()
    } catch (error) {
      notification.error({
        key: feedbackNoticeKey,
        message: 'Не удалось сохранить обратную связь',
        description: error.message,
      })
    } finally {
      setSaving(false)
    }
  }

  // Pressing the button applies what is already in the form to the whole group;
  // an empty form only turns the mode on and waits for the first edit.
  function toggleBulk(checked) {
    setApplyToAll(checked)
    const hasValues = Boolean(test.failureReason?.trim() || comment.trim())
    if (checked && hasValues) save({ failureReason: test.failureReason, failureComment: comment }, true)
  }

  return (
    <Space direction={compact ? 'horizontal' : 'vertical'} size={compact ? 6 : 8} style={{ width: '100%' }} wrap onClick={(event) => event.stopPropagation()}>
      <Select
        size={compact ? 'small' : 'middle'}
        style={{ minWidth: compact ? 150 : 220 }}
        placeholder="Причина падения"
        className="failure-reason-select"
        value={test.failureReason || undefined}
        options={failureReasons}
        loading={saving}
        onChange={(failureReason) => save({ failureReason, failureComment: comment })}
        allowClear
      />
      <Input
        size={compact ? 'small' : 'middle'}
        style={{ minWidth: compact ? 180 : 260 }}
        placeholder="Комментарий к падению"
        maxLength={5000}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        onBlur={() => {
          if (comment !== (test.failureComment || '')) save({ failureReason: test.failureReason, failureComment: comment })
        }}
      />
      {/* A span keeps the tooltip alive while the button is disabled. */}
      <Tooltip title={canApplyToAll
        ? 'Причина и комментарий сохранятся у всех упавших и сломанных тестов отчёта с такой же ошибкой'
        : 'Других тестов отчёта с такой же ошибкой нет'}>
        <span style={{ display: 'inline-flex' }}>
          <Button
            size={compact ? 'small' : 'middle'}
            type={applyToAll ? 'primary' : 'default'}
            disabled={!canApplyToAll || saving}
            aria-pressed={applyToAll}
            onClick={() => toggleBulk(!applyToAll)}
          >
            Ко всем с такой же ошибкой{canApplyToAll ? ` (${otherCount})` : ''}
          </Button>
        </span>
      </Tooltip>
    </Space>
  )
}
