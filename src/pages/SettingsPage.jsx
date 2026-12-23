import { Alert, Card, Space, Switch, Tag, Typography } from 'antd'
import PageHeading from '../components/PageHeading'
import StorageCard from '../components/StorageCard'
import { useSettings } from '../settings/SettingsContext'

const { Text } = Typography

export default function SettingsPage({ workspaces = [], workspaceId }) {
  const { settings, update } = useSettings()

  return (
    <>
      <PageHeading
        eyebrow="ПЕРСОНАЛЬНЫЕ НАСТРОЙКИ"
        title="Настройки"
        description="Настройки интерфейса хранятся в этом браузере. Управление хранилищем удаляет данные выбранного пространства безвозвратно."
      />

      <Card
        className="settings-card"
        title={<Space size={8}>Отчёт <Tag className="tag-brand">Бета</Tag></Space>}
      >
        <div className="settings-row">
          <div className="settings-row-copy">
            <Text strong>Allure style таблицы</Text>
            <Text type="secondary" className="settings-row-hint">
              Отчёт открывается как дерево наборов слева и карточка выбранного кейса справа:
              статусы, длительность, шаги и форма причины падения — без раскрывающихся строк.
            </Text>
          </div>
          <Switch
            checked={settings.experimentalTables}
            onChange={(value) => update({ experimentalTables: value })}
            aria-label="Allure style таблицы"
          />
        </div>

        <Alert
          className="settings-note"
          type="info"
          showIcon
          message="Вид применяется к отчёту периода и к отчёту прогона из истории запусков."
          description="Если что-то выглядит не так, выключите тумблер — обычная таблица останется без изменений."
        />
      </Card>

      <StorageCard workspaces={workspaces} workspaceId={workspaceId} />
    </>
  )
}
