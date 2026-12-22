import { useEffect, useRef, useState } from 'react'
import { Alert, Empty, Spin, Tabs, Tag, Tooltip, Typography } from 'antd'
import { AttachmentList, LinkList, StepNode } from '../ResultDetailsDrawer'
import { FailureFeedbackFields } from '../RunDetails'
import { getResultDetails } from '../../services/dataService'
import { formatDate } from '../../utils/format'
import { testDisplayName } from '../../utils/reportView'
import { formatTestDuration, getStatusMeta, StatusBadge } from './meta'

const { Text, Title } = Typography

/**
 * Details are fetched per run and cached for the lifetime of the pane: flipping
 * between cases should not re-download the same step tree. A cancelled request
 * never writes into the cache or state.
 */
function useResultDetails(resultId) {
  const cache = useRef(new Map())
  const [state, setState] = useState({ loading: false, error: null, details: null })

  useEffect(() => {
    if (resultId == null) {
      setState({ loading: false, error: null, details: null })
      return undefined
    }
    if (cache.current.has(resultId)) {
      setState({ loading: false, error: null, details: cache.current.get(resultId) })
      return undefined
    }

    let cancelled = false
    setState({ loading: true, error: null, details: null })
    getResultDetails(resultId)
      .then((details) => {
        cache.current.set(resultId, details)
        if (!cancelled) setState({ loading: false, error: null, details })
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, error: error.message || 'Не удалось загрузить детали', details: null })
      })
    return () => { cancelled = true }
  }, [resultId])

  return state
}

function StatusDots({ statuses, caption }) {
  if (!statuses.length) return null
  return (
    <div className="allure-history">
      {statuses.map((status, index) => {
        const meta = getStatusMeta(status)
        return (
          <Tooltip key={`${status}-${index}`} title={meta.label}>
            <span className="allure-history-dot" style={{ background: meta.color }} />
          </Tooltip>
        )
      })}
      {caption ? <Text type="secondary" className="allure-history-caption">{caption}</Text> : null}
    </div>
  )
}

function Overview({ test, details, loading, error, reload, signatureGroups }) {
  const steps = Array.isArray(details?.steps) ? details.steps : []
  const beforeSteps = Array.isArray(details?.beforeSteps) ? details.beforeSteps : []
  const afterSteps = Array.isArray(details?.afterSteps) ? details.afterSteps : []
  const attachments = Array.isArray(details?.attachments) ? details.attachments : []
  const parameters = Array.isArray(details?.parameters) ? details.parameters : []
  const trace = details?.statusDetails?.trace
  const isFailure = test.status === 'failed' || test.status === 'broken'
  const tags = Array.isArray(test.tags) ? test.tags : []
  const links = Array.isArray(details?.links) ? details.links : []
  const tmsLinks = links.filter((link) => String(link.type || '').toLowerCase() === 'tms')
  // @Issue and @Issues both arrive as `type = "issue"`: a repeatable annotation
  // produces one link per issue, so the report lists them all together.
  const issueLinks = links.filter((link) => String(link.type || '').toLowerCase() === 'issue')

  return (
    <>
      <dl className="allure-meta">
        <dt>Длительность</dt><dd>{formatTestDuration(test.durationMs)}</dd>
        <dt>Набор</dt><dd>{test.suiteName || '—'}</dd>
        {test.classDisplayName ? <><dt>Класс</dt><dd>{test.classDisplayName}</dd></> : null}
        <dt>Владелец</dt><dd>{test.owner || '—'}</dd>
        <dt>Эпик</dt><dd>{test.epic || '—'}</dd>
        <dt>Контур</dt><dd>{test.circuit || '—'}</dd>
        <dt>Запуск</dt><dd>{formatDate(test.startDate, true)}</dd>
        <dt>Теги</dt>
        <dd>{tags.length ? tags.map((tag) => <Tag key={tag}>{tag}</Tag>) : '—'}</dd>
        {tmsLinks.length ? (
          <>
            <dt>TMS</dt>
            <dd className="allure-meta-tms"><LinkList links={tmsLinks} /></dd>
          </>
        ) : null}
        {issueLinks.length ? (
          <>
            <dt>Issues</dt>
            <dd className="allure-meta-issues"><LinkList links={issueLinks} /></dd>
          </>
        ) : null}
      </dl>

      {isFailure && test.resultId != null ? (
        <section className="allure-feedback">
          <div className="allure-section-title">Обратная связь по падению</div>
          <FailureFeedbackFields key={test.rowKey} test={test} reload={reload} signatureGroups={signatureGroups} />
        </section>
      ) : null}

      {isFailure && test.message ? (
        <section className="allure-section">
          <div className="allure-section-title">Сообщение об ошибке</div>
          <pre className="allure-pre">{test.message}</pre>
        </section>
      ) : null}

      {beforeSteps.length ? (
        <section className="allure-section">
          <div className="allure-section-title">Подготовка (before)</div>
          <ol className="step-list">
            {beforeSteps.map((step, index) => <StepNode key={index} step={step} collapsePassed />)}
          </ol>
        </section>
      ) : null}

      <section className="allure-section">
        <div className="allure-section-title">Выполнение</div>
        {test.resultId == null ? (
          <Text type="secondary">Кейс ещё не запускался — шагов нет.</Text>
        ) : loading ? (
          <Spin size="small" />
        ) : error ? (
          <Alert type="error" showIcon message={error} />
        ) : steps.length ? (
          <ol className="step-list">
            {steps.map((step, index) => <StepNode key={index} step={step} collapsePassed />)}
          </ol>
        ) : (
          <Text type="secondary">
            Шагов нет: они появляются только из импорта allure-results.
          </Text>
        )}
      </section>

      {afterSteps.length ? (
        <section className="allure-section">
          <div className="allure-section-title">Завершение (after)</div>
          <ol className="step-list">
            {afterSteps.map((step, index) => <StepNode key={index} step={step} collapsePassed />)}
          </ol>
        </section>
      ) : null}

      {parameters.length ? (
        <section className="allure-section">
          <div className="allure-section-title">Параметры</div>
          <div className="allure-parameters">
            {parameters.map((parameter, index) => (
              <div key={`${parameter.name}-${index}`} className="allure-parameter">
                <span className="allure-parameter-name">{parameter.name}</span>
                <span className="allure-parameter-value">{parameter.value}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {attachments.length ? (
        <section className="allure-section">
          <div className="allure-section-title">Вложения</div>
          <AttachmentList attachments={attachments} />
        </section>
      ) : null}

      {trace ? (
        <section className="allure-section">
          <div className="allure-section-title">Стектрейс</div>
          <pre className="result-trace">{trace}</pre>
        </section>
      ) : null}
    </>
  )
}

function History({ test }) {
  if (test.runCount == null) {
    return (
      <Alert
        type="info"
        showIcon
        message="История запусков недоступна в отчёте отдельного прогона"
        description="Откройте отчёт периода: там строки объединены с каталогом, и для кейса видна динамика запусков."
      />
    )
  }
  if (!test.runCount) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="В отчёте нет запусков этого кейса" />
  }

  // recentStatuses is newest-first; the timeline reads left to right.
  const statuses = Array.isArray(test.recentStatuses) ? [...test.recentStatuses].reverse() : []

  return (
    <>
      <dl className="allure-meta">
        <dt>Запусков</dt><dd>{test.runCount}</dd>
        <dt>Первый</dt><dd>{formatDate(test.firstStartDate, true)}</dd>
        <dt>Последний</dt><dd>{formatDate(test.latestStartDate, true)}</dd>
        <dt>Динамика</dt>
        <dd><StatusDots statuses={statuses} caption={statuses.length ? 'последние запуски — справа новее' : null} /></dd>
      </dl>
      <div className="allure-tags-row">
        {test.flaky ? <Tag color="gold">flaky</Tag> : null}
        {test.staleGreen ? <Tag color="orange">stale green</Tag> : null}
        {test.regressed ? <Tag color="red">regressed</Tag> : null}
        {test.retryFixed ? <Tag color="green">retry fixed</Tag> : null}
      </div>
      <Text type="secondary" className="allure-footnote">
        История ограничена запусками внутри окна отчёта (до пяти последних статусов).
      </Text>
    </>
  )
}

function Retries({ test }) {
  // A launch row carries the whole retry chain of its test; a report row has
  // only aggregates across the report window.
  if (Array.isArray(test.attempts)) {
    const attempts = test.attempts
    if (attempts.length <= 1) {
      return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Повторов не было" />
    }
    const first = attempts[0]
    const last = attempts[attempts.length - 1]
    const isFailure = (status) => status === 'failed' || status === 'broken'
    const retryFixed = isFailure(first.status) && last.status === 'passed'
    const regressed = first.status === 'passed' && isFailure(last.status)

    return (
      <>
        <dl className="allure-meta">
          <dt>Запусков</dt><dd>{attempts.length}</dd>
          <dt>Повторов</dt><dd>{attempts.length - 1}</dd>
          <dt>Итог</dt>
          <dd>
            {retryFixed
              ? <Tag color="green">исправлен повтором</Tag>
              : regressed ? <Tag color="red">регресс</Tag> : <Text type="secondary">без изменений</Text>}
          </dd>
        </dl>
        <ol className="allure-attempts">
          {attempts.map((attempt, index) => (
            <li key={attempt.resultId} className="allure-attempt">
              <span className="allure-attempt-index">#{index + 1}</span>
              <StatusBadge status={attempt.status} />
              <span className="allure-attempt-duration">{formatTestDuration(attempt.durationMs)}</span>
              <span className="allure-attempt-date">{formatDate(attempt.startDate, true)}</span>
            </li>
          ))}
        </ol>
        <Text type="secondary" className="allure-footnote">
          Строка в таблице отражает последнюю попытку. Все попытки сохранены из архива allure-results.
        </Text>
      </>
    )
  }

  if (test.runCount == null) {
    return (
      <Alert
        type="info"
        showIcon
        message="Повторы недоступны в отчёте отдельного прогона"
        description="Откройте отчёт периода, чтобы увидеть все попытки кейса в окне отчёта."
      />
    )
  }
  if (test.runCount <= 1) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Повторов не было" />
  }

  const statuses = Array.isArray(test.recentStatuses) ? [...test.recentStatuses].reverse() : []

  return (
    <>
      <dl className="allure-meta">
        <dt>Запусков</dt><dd>{test.runCount}</dd>
        <dt>Повторов</dt><dd>{test.runCount - 1}</dd>
      </dl>
      <StatusDots statuses={statuses} />
      <Text type="secondary" className="allure-footnote">
        Полный список попыток с датами и деталями доступен в аналитике отчёта.
      </Text>
    </>
  )
}

export default function TestDetailsPane({ test, reload, signatureGroups }) {
  const { loading, error, details } = useResultDetails(test?.resultId)

  if (!test) return null

  return (
    <div className="allure-detail">
      <div className="allure-detail-head">
        <Text
          type="secondary"
          className="allure-detail-path"
          ellipsis={{ tooltip: test.path }}
          copyable={{ text: test.path, tooltips: ['Скопировать путь', 'Скопировано'] }}
        >
          {test.path}
        </Text>
        <div className="allure-detail-title-row">
          <StatusBadge status={test.status} />
          <Title level={3} className="allure-detail-title">{testDisplayName(test)}</Title>
          {test.inCatalog === false ? <Tag color="orange">не зарегистрирован</Tag> : null}
        </div>
      </div>

      <Tabs
        key={test.rowKey}
        defaultActiveKey="overview"
        className="allure-tabs"
        items={[
          { key: 'overview', label: 'Обзор', children: <Overview test={test} details={details} loading={loading} error={error} reload={reload} signatureGroups={signatureGroups} /> },
          { key: 'history', label: 'История', children: <History test={test} /> },
          { key: 'retries', label: 'Повторы', children: <Retries test={test} /> },
        ]}
      />
    </div>
  )
}
