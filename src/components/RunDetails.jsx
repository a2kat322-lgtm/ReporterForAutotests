import { useMemo, useState } from 'react'
import { Checkbox, Input, Select, Space, Tooltip, message } from 'antd'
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

/**
 * Failure feedback of one run. With `signatureGroups` (ids of the report runs
 * grouped by normalized error) the form can write the same reason and comment
 * to the whole error group: the checkbox applies the current values right away
 * and keeps applying them on later edits.
 */
export function FailureFeedbackFields({ test, reload, signatureGroups, compact = false }) {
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
        message.success(`Причина и комментарий сохранены у ${updated} тестов с такой же ошибкой`)
      } else {
        await updateResultFeedback(test.resultId, values)
        message.success('Обратная связь по падению сохранена')
      }
      reload()
    } catch (error) {
      message.error(error.message)
    } finally {
      setSaving(false)
    }
  }

  // Checking the box applies what is already in the form to the whole group;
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
      <Tooltip title={canApplyToAll
        ? 'Причина и комментарий сохранятся у всех упавших и сломанных тестов отчёта с такой же ошибкой'
        : 'Других тестов отчёта с такой же ошибкой нет'}>
        <Checkbox
          checked={applyToAll}
          disabled={!canApplyToAll || saving}
          onChange={(event) => toggleBulk(event.target.checked)}
        >
          Ко всем с такой же ошибкой{canApplyToAll ? ` (${otherCount})` : ''}
        </Checkbox>
      </Tooltip>
    </Space>
  )
}
