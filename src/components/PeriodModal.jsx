import { useEffect } from 'react'
import { DatePicker, Form, Input, Modal } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import dayjs from 'dayjs'
import { APP_TIME_ZONE } from '../constants'
import { boundaryMoment, boundaryValue } from '../utils/format'

// Pick a date range; the time defaults to the whole day and can be narrowed
// down to the minute. The picker edits the wall clock of APP_TIME_ZONE.
// `defaultOpenValue` (not the deprecated `defaultValue`) is what rc-picker
// applies to a side when a date is picked.
const RANGE_TIME = {
  format: 'HH:mm',
  defaultOpenValue: [dayjs().startOf('day'), dayjs().startOf('day').hour(23).minute(59)],
}

/**
 * Create/edit form for a period. `period` switches the modal into edit mode and
 * pre-fills the fields; the parent decides whether to POST or PATCH.
 */
export default function PeriodModal({ open, onCancel, onSubmit, period }) {
  const [form] = Form.useForm()
  const editing = Boolean(period)

  // `destroyOnHidden` unmounts the fields, so values are (re)filled on every open.
  useEffect(() => {
    if (!open) return
    if (period) {
      form.setFieldsValue({
        name: period.name,
        environment: period.environment,
        period: [
          boundaryMoment(period.startedAt, period.startedAtTime),
          boundaryMoment(period.endedAt, period.endedAtTime, true),
        ],
      })
    } else {
      form.resetFields()
    }
  }, [open, period, form])

  const submit = async () => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return // keep the modal open so the user can fix validation errors
    }
    const { period: range, ...rest } = values
    await onSubmit({
      ...rest,
      startedAt: boundaryValue(range[0], '00:00'),
      endedAt: boundaryValue(range[1], '23:59'),
    })
  }

  return (
    <Modal
      title={editing ? 'Изменить тестовый период' : 'Создать тестовый период'}
      open={open}
      onCancel={onCancel}
      onOk={submit}
      okText={editing ? 'Сохранить' : 'Создать период'}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="Название периода" rules={[{ required: true, message: 'Введите название периода' }]}>
          <Input placeholder="например, Релиз 2.5.0" />
        </Form.Item>
        <Form.Item name="environment" label="Окружение" rules={[{ required: true, message: 'Введите окружение' }]}>
          <Input placeholder="например, dso" />
        </Form.Item>
        <Form.Item
          name="period"
          label="Период тестирования"
          rules={[
            { required: true, message: 'Выберите период тестирования' },
            { validator: (_, value) => (value?.[1]?.isBefore(value?.[0]) ? Promise.reject(new Error('Дата окончания не может быть раньше даты начала')) : Promise.resolve()) },
          ]}
        >
          <DatePicker.RangePicker
            className="full-width"
            locale={ruRU.DatePicker}
            showTime={RANGE_TIME}
            format="DD.MM.YYYY HH:mm"
          />
        </Form.Item>
      </Form>
    </Modal>
  )
}
