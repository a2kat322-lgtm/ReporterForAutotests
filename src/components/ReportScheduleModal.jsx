import { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Switch,
  TimePicker,
  Tooltip,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import { APP_TIME_ZONE } from '../constants'
import { dateOnly, formatBoundary, formatZonedDateTime, timeOfDay, todayInZone } from '../utils/format'

const { Text } = Typography

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Ежедневно' },
  { value: 'weekdays', label: 'Только будни' },
]

/** TimePicker edits the wall clock of `APP_TIME_ZONE`, so no zone conversion applies. */
function clockMoment(value) {
  const [hour, minute] = (timeOfDay(value) || '10:00').split(':').map(Number)
  return dayjs().hour(hour).minute(minute).second(0)
}

function defaultValues() {
  return {
    enabled: true,
    frequency: 'daily',
    timeOfDay: clockMoment('10:00'),
    windowHours: 24,
    nameTemplate: 'Автоотчёт {date}',
  }
}

/**
 * Configure the single report schedule of a period. The API owns the next
 * occurrence and the period window; the form only sends the cadence.
 *
 * `onSubmit`/`onDelete`/`onRunNow` return a promise that resolves after the
 * parent has shown its message and closed the modal on success.
 */
export default function ReportScheduleModal({ open, onCancel, onSubmit, onDelete, onRunNow, period }) {
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(null)
  const schedule = period?.schedule ?? null
  const editing = Boolean(schedule)
  const windowHours = Form.useWatch('windowHours', form) ?? schedule?.windowHours ?? 24
  // A finished period has no room for a forward-looking window, so a manual
  // «Создать отчёт сейчас» would fail; the button is disabled instead.
  const endedAt = dateOnly(period?.endedAt)
  const periodOver = Boolean(endedAt) && endedAt < todayInZone(APP_TIME_ZONE)

  // `destroyOnHidden` unmounts the fields, so values are (re)filled on every open.
  useEffect(() => {
    if (!open) return
    if (schedule) {
      form.setFieldsValue({
        enabled: schedule.enabled,
        frequency: schedule.frequency,
        timeOfDay: clockMoment(schedule.timeOfDay),
        windowHours: schedule.windowHours,
        nameTemplate: schedule.nameTemplate,
      })
    } else {
      form.setFieldsValue(defaultValues())
    }
  }, [open, schedule, form])

  const submit = async () => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return // keep the modal open so the user can fix validation errors
    }
    const payload = {
      enabled: values.enabled,
      frequency: values.frequency,
      timeOfDay: values.timeOfDay.format('HH:mm'),
      windowHours: values.windowHours,
      nameTemplate: values.nameTemplate.trim(),
    }
    setBusy('save')
    try {
      await onSubmit(payload)
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    setBusy('delete')
    try {
      await onDelete()
    } finally {
      setBusy(null)
    }
  }

  const runNow = async () => {
    setBusy('run')
    try {
      await onRunNow()
    } finally {
      setBusy(null)
    }
  }

  // Delete sits on the left, the actions that complete the dialog on the right;
  // one flexible footer instead of a wrapped row of four buttons.
  const footer = (
    <div className="schedule-footer">
      <div className="schedule-footer-left">
        {editing && (
          <Popconfirm
            title="Удалить расписание?"
            description="Уже созданные отчёты останутся; новые перестанут появляться."
            okText="Удалить"
            okButtonProps={{ danger: true }}
            cancelText="Отмена"
            onConfirm={remove}
          >
            <Tooltip title="Удалить расписание">
              <Button danger type="text" loading={busy === 'delete'} disabled={busy != null && busy !== 'delete'}>
                Удалить
              </Button>
            </Tooltip>
          </Popconfirm>
        )}
      </div>
      <div className="schedule-footer-right">
        {editing && (
          <Tooltip title={periodOver ? 'Период завершён: окно отчёта некуда открыть' : undefined}>
            <span>
              <Button
                onClick={runNow}
                loading={busy === 'run'}
                disabled={periodOver || (busy != null && busy !== 'run')}
              >
                Создать отчёт сейчас
              </Button>
            </span>
          </Tooltip>
        )}
        <Button onClick={onCancel} disabled={busy != null}>
          Отмена
        </Button>
        <Button
          type="primary"
          onClick={submit}
          loading={busy === 'save'}
          disabled={busy != null && busy !== 'save'}
        >
          Сохранить
        </Button>
      </div>
    </div>
  )

  return (
    <Modal
      title="Расписание отчётов"
      open={open}
      onCancel={onCancel}
      width={720}
      destroyOnHidden
      footer={footer}
    >
      <div className="schedule-modal-period">
        <Text strong>{period?.name}</Text>
        <Text type="secondary">
          {' · '}
          {formatBoundary(period?.startedAt, period?.startedAtTime)} — {formatBoundary(period?.endedAt, period?.endedAtTime)}
        </Text>
      </div>
      <Form form={form} layout="vertical">
        <Form.Item
          name="enabled"
          label="Автоматически создавать отчёты"
          valuePropName="checked"
          extra="Если ближайший отчёт окажется за границами периода, расписание сохранится выключенным."
        >
          <Switch />
        </Form.Item>
        <Form.Item name="frequency" label="Периодичность">
          <Select options={FREQUENCY_OPTIONS} />
        </Form.Item>
        <Form.Item
          name="timeOfDay"
          label={`Время запуска (${APP_TIME_ZONE})`}
          rules={[{ required: true, message: 'Выберите время запуска' }]}
        >
          <TimePicker format="HH:mm" allowClear={false} minuteStep={5} className="full-width" />
        </Form.Item>
        <Form.Item
          name="windowHours"
          label="Окно отчёта, часов"
          extra="Окно начинается в момент запуска и длится столько часов."
          rules={[{ required: true, message: 'Укажите окно отчёта' }]}
        >
          <InputNumber min={1} max={720} addonAfter="ч" />
        </Form.Item>
        <Form.Item
          name="nameTemplate"
          label="Название отчёта"
          rules={[
            { required: true, message: 'Введите название отчёта' },
            { whitespace: true, message: 'Название не может состоять из пробелов' },
          ]}
          extra="Подстановки: {date} — дата, {time} — время, {period} — название периода."
        >
          <Input placeholder="например, Автоотчёт {date}" />
        </Form.Item>
      </Form>
      <Text type="secondary" className="schedule-hint">
        Отчёт создаётся в фоне в течение минуты после запуска и охватывает {windowHours} ч вперёд,
        не выходя за конец периода; результаты попадают в него по мере поступления.
      </Text>
      {editing && (
        <div className="schedule-state">
          {schedule.enabled ? (
            <Text type="secondary">Следующий отчёт: {formatZonedDateTime(schedule.nextRunAt)}</Text>
          ) : (
            <Text type="secondary">Расписание выключено — отчёты по нему не создаются.</Text>
          )}
          {schedule.lastRunAt && (
            <Text type="secondary">Последний отчёт: {formatZonedDateTime(schedule.lastRunAt)}</Text>
          )}
          {schedule.lastError && (
            <Alert
              type="warning"
              showIcon
              message="Последний запуск завершился ошибкой"
              description={schedule.lastError}
            />
          )}
        </div>
      )}
    </Modal>
  )
}
