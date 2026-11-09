import { useEffect } from 'react'
import { DatePicker, Form, Input, Modal } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import dayjs from 'dayjs'
import { APP_TIME_ZONE } from '../constants'
import { dateOnly } from '../utils/format'

/**
 * Create/edit form for a report. `report` switches the modal into edit mode and
 * pre-fills the fields; the parent decides whether to POST or PATCH.
 */
export default function ReportModal({ open, onCancel, onSubmit, report }) {
  const [form] = Form.useForm()
  const editing = Boolean(report)

  // `destroyOnHidden` unmounts the fields, so values are (re)filled on every open.
  useEffect(() => {
    if (!open) return
    if (report) {
      form.setFieldsValue({
        name: report.name,
        period: [dayjs(dateOnly(report.startDate)), dayjs(dateOnly(report.endDate))],
      })
    } else {
      form.resetFields()
    }
  }, [open, report, form])

  const submit = async () => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return // keep the modal open so the user can fix validation errors
    }
    await onSubmit({
      name: values.name,
      startDate: values.period[0].format('YYYY-MM-DD'),
      endDate: values.period[1].format('YYYY-MM-DD'),
    })
  }

  return (
    <Modal
      title={editing ? 'Изменить отчёт' : 'Создать отчёт'}
      open={open}
      onCancel={onCancel}
      onOk={submit}
      okText={editing ? 'Сохранить' : 'Создать отчёт'}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="Название отчёта" rules={[{ required: true, message: 'Введите название отчёта' }]}>
          <Input placeholder="например, Регрессионный прогон" />
        </Form.Item>
        <Form.Item
          name="period"
          label="Период результатов тестов"
          rules={[
            { required: true, message: 'Выберите период результатов тестов' },
            { validator: (_, value) => (value?.[1]?.isBefore(value?.[0], 'day') ? Promise.reject(new Error('Дата окончания не может быть раньше даты начала')) : Promise.resolve()) },
          ]}
        >
          <DatePicker.RangePicker className="full-width" locale={ruRU.DatePicker} />
        </Form.Item>
        <div className="form-hint">Автоматические запуски тестов, пересекающиеся с этим периодом, попадут в отчёт. Дни считаются в часовом поясе {APP_TIME_ZONE}.</div>
      </Form>
    </Modal>
  )
}
