import { useEffect } from 'react'
import { DatePicker, Form, Input, Modal } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import dayjs from 'dayjs'
import { APP_TIME_ZONE } from '../constants'
import { dateOnly } from '../utils/format'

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
        period: [dayjs(dateOnly(period.startedAt)), dayjs(dateOnly(period.endedAt))],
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
    const { period, ...rest } = values
    await onSubmit({
      ...rest,
      startedAt: period[0].format('YYYY-MM-DD'),
      endedAt: period[1].format('YYYY-MM-DD'),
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
            { validator: (_, value) => (value?.[1]?.isBefore(value?.[0], 'day') ? Promise.reject(new Error('Дата окончания не может быть раньше даты начала')) : Promise.resolve()) },
          ]}
        >
          <DatePicker.RangePicker className="full-width" locale={ruRU.DatePicker} />
        </Form.Item>
        <div className="form-hint">Дни периода, его отчётов и аналитики считаются в часовом поясе {APP_TIME_ZONE}.</div>
      </Form>
    </Modal>
  )
}
