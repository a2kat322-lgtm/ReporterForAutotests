// Allure-style view definitions and the pure tree model shared by the
// experimental report view. Keeping the grouping logic out of the component
// makes the different display modes trivially testable and cheap to extend.

import { normalizeErrorMessage } from '../../utils/errorSignature'

export const REPORT_VIEWS = [
  { id: 'overview', label: 'Обзор', hint: 'Наборы и тесты' },
  { id: 'categories', label: 'Категории', hint: 'Дефект продукта/теста → ошибка → тесты' },
  { id: 'suites', label: 'Наборы', hint: 'Набор → тест-класс → тесты' },
  { id: 'behaviors', label: 'Поведение', hint: 'Эпик → feature → story' },
  { id: 'packages', label: 'Пакеты', hint: 'Java-пакет → тест-класс → тесты' },
]

export const VIEW_IDS = REPORT_VIEWS.map((view) => view.id)

export const DEFAULT_VIEW = 'overview'

const FALLBACK_SUITE = 'Без набора'
const FALLBACK_EPIC = 'Без эпика'
const FALLBACK_FEATURE = 'Без feature'
const FALLBACK_STORY = 'Без story'
const FALLBACK_PACKAGE = 'Без пакета'
const FALLBACK_CLASS = 'Без класса'

const CATEGORY_DEFECT_PRODUCT = 'Дефект продукта'
const CATEGORY_DEFECT_TEST = 'Дефект теста'
const CATEGORY_NONE = 'Без категории'
const CATEGORY_ORDER = [CATEGORY_DEFECT_PRODUCT, CATEGORY_DEFECT_TEST, CATEGORY_NONE]
const FALLBACK_ERROR = 'Без сообщения об ошибке'

// `path` is usually `com.example.junit5.AdminTest#tk4` (Allure-style, with a
// method after `#`) or a bare `com.example.junit5.AdminTest` (form contract).
// Some archives store only `fullName` as `com.example.AdminTest.tk4`: a
// lower-case last segment then names the method, not the class.
function classFromPath(path) {
  const raw = path || ''
  const hash = raw.indexOf('#')
  if (hash >= 0) return raw.slice(0, hash)
  const parts = raw.split('.')
  const last = parts[parts.length - 1] || ''
  if (parts.length >= 2 && /^[a-z_$]/.test(last)) return parts.slice(0, -1).join('.')
  return raw
}

function simpleName(fqcn) {
  const idx = fqcn.lastIndexOf('.')
  return idx >= 0 ? fqcn.slice(idx + 1) : fqcn
}

function packageOf(fqcn) {
  const idx = fqcn.lastIndexOf('.')
  return idx >= 0 ? fqcn.slice(0, idx) : ''
}

function classInfo(row) {
  const fqcn = classFromPath(row.path)
  const simple = simpleName(fqcn)
  return {
    fqcn,
    label: simple || FALLBACK_CLASS,
    title: fqcn || undefined,
    // Two classes with the same simple name may live in different packages
    // under one suite; the FQCN keeps their group keys distinct.
    key: fqcn || FALLBACK_CLASS,
  }
}

function categoryLabel(row) {
  if (row.status === 'failed') return CATEGORY_DEFECT_PRODUCT
  if (row.status === 'broken') return CATEGORY_DEFECT_TEST
  return CATEGORY_NONE
}

// Error groups inside a defect category: the same normalized fingerprint as
// the «Подписи ошибок» table collapses failures that differ only by ids,
// numbers and file locations. The label is the first line of the first
// message in the group so a person sees the familiar error text, not the
// `<n>` placeholders of the fingerprint.
function errorInfo(row) {
  const raw = String(row.message ?? '').trim()
  if (!raw) {
    return {
      signature: '(без сообщения)',
      label: FALLBACK_ERROR,
      title: 'У теста нет текста ошибки',
    }
  }
  const firstLine = raw.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || raw
  return {
    signature: normalizeErrorMessage(raw),
    label: firstLine.replace(/\s+/g, ' ').slice(0, 160),
    title: raw.length > 600 ? `${raw.slice(0, 600)}…` : raw,
  }
}

function storyLabel(row) {
  return row.caseName || row.name || FALLBACK_STORY
}

// Each view maps a row onto the ordered list of group labels from the root down
// to the leaf that directly holds the tests. Labels are the display value and
// `title` is an optional tooltip (the full FQCN of a class).
const VIEW_SEGMENTS = {
  overview(row) {
    return [{ label: row.suiteName || FALLBACK_SUITE }]
  },
  categories(row) {
    const category = categoryLabel(row)
    // Passed/skipped tests have no defect to classify by error; they stay a
    // flat list under «Без категории».
    if (category === CATEGORY_NONE) return [{ label: category }]
    const error = errorInfo(row)
    return [
      { label: category },
      { label: error.label, title: error.title, key: error.signature },
    ]
  },
  suites(row) {
    const cls = classInfo(row)
    return [
      { label: row.suiteName || FALLBACK_SUITE },
      { label: cls.label, title: cls.title, key: cls.key },
    ]
  },
  behaviors(row) {
    return [
      { label: row.epic || FALLBACK_EPIC },
      { label: row.suiteName || FALLBACK_FEATURE },
      { label: storyLabel(row) },
    ]
  },
  packages(row) {
    const cls = classInfo(row)
    return [
      { label: packageOf(cls.fqcn) || FALLBACK_PACKAGE },
      { label: cls.label, title: cls.title, key: cls.key },
    ]
  },
}

function keyFor(viewId, segments) {
  return `${viewId}/${segments.map((segment) => encodeURIComponent(segment.key ?? segment.label)).join('/')}`
}

/**
 * Stable identity of the leaf group a row belongs to, used to assign the `#N`
 * order numbers from the base rows so hiding statuses never renumbers rows.
 */
export function leafKey(row, viewId) {
  return keyFor(viewId, VIEW_SEGMENTS[viewId](row))
}

/**
 * Group keys on the path from a view root to the leaf group of a row. Used to
 * open the branch of the selected case when the display mode changes, so the
 * selection stays visible in the tree as well as in the details pane.
 */
export function groupKeysForRow(row, viewId) {
  const parts = leafKey(row, viewId).split('/')
  const keys = []
  for (let index = 1; index < parts.length; index += 1) {
    keys.push(parts.slice(0, index + 1).join('/'))
  }
  return keys
}

/**
 * Builds the nested group tree for a view. `rows` are already narrowed by the
 * search and filters; `compare` sorts tests inside each leaf group and
 * `orderByKey` maps `row.rowKey` to the pre-computed order number.
 */
export function buildViewTree(rows, viewId, compare, orderByKey) {
  const roots = []
  const byKey = new Map()

  for (const row of rows) {
    const segments = VIEW_SEGMENTS[viewId](row)
    let siblings = roots
    let keyPrefix = viewId
    let leaf = null
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index]
      keyPrefix = `${keyPrefix}/${encodeURIComponent(segment.key ?? segment.label)}`
      let node = byKey.get(keyPrefix)
      if (!node) {
        node = {
          key: keyPrefix,
          label: segment.label,
          title: segment.title,
          depth: index,
          tests: [],
          subgroups: [],
        }
        byKey.set(keyPrefix, node)
        siblings.push(node)
      }
      siblings = node.subgroups
      leaf = node
    }
    leaf.tests.push({ ...row, order: orderByKey?.get(row.rowKey) ?? 0 })
  }

  const finalize = (node) => {
    const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
    let count = 0
    for (const child of node.subgroups) {
      finalize(child)
      for (const status of Object.keys(counts)) counts[status] += child.counts[status]
      count += child.count
    }
    for (const test of node.tests) {
      if (counts[test.status] !== undefined) counts[test.status] += 1
      count += 1
    }
    node.counts = counts
    node.count = count
  }
  roots.forEach(finalize)

  const categoryIndex = new Map(CATEGORY_ORDER.map((label, index) => [label, index]))
  const byLabel = (left, right) => left.label.localeCompare(right.label, 'ru', { sensitivity: 'base' })
  const sortGroups = (nodes, depth) => {
    if (viewId === 'categories' && depth === 0) {
      // Categories have a fixed order (product defect, test defect, none).
      nodes.sort((left, right) => (
        (categoryIndex.get(left.label) ?? CATEGORY_ORDER.length)
        - (categoryIndex.get(right.label) ?? CATEGORY_ORDER.length)
      ))
    } else if (viewId === 'categories' && depth === 1) {
      // Inside a category the most frequent error is on top, ties by name.
      nodes.sort((left, right) => right.count - left.count || byLabel(left, right))
    } else {
      nodes.sort(byLabel)
    }
    for (const node of nodes) {
      node.tests.sort(compare)
      sortGroups(node.subgroups, depth + 1)
    }
  }

  sortGroups(roots, 0)
  return roots
}

/** Every test under the given roots in document order (groups before their subgroups). */
export function flattenTests(nodes) {
  const tests = []
  const walk = (list) => {
    for (const node of list) {
      tests.push(...node.tests)
      walk(node.subgroups)
    }
  }
  walk(nodes)
  return tests
}

/** Keys of every group node (any depth), for expand/collapse all. */
export function collectGroupKeys(nodes) {
  const keys = []
  const walk = (list) => {
    for (const node of list) {
      keys.push(node.key)
      walk(node.subgroups)
    }
  }
  walk(nodes)
  return keys
}
