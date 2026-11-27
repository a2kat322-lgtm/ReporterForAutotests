/* eslint-disable react-refresh/only-export-components -- the provider and its hook belong together */
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const STORAGE_KEY = 'reporter-for-autotests-settings'

export const defaultSettings = {
  // Master-detail report layout with the suite tree on the left. On by default;
  // a user who switched it off keeps that choice through localStorage.
  experimentalTables: true,
}

const SettingsContext = createContext({ settings: defaultSettings, update: () => {} })

function readStoredSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    if (!stored || typeof stored !== 'object') return defaultSettings
    // Unknown keys are kept as-is: a newer build may have written them.
    return { ...defaultSettings, ...stored }
  } catch {
    return defaultSettings
  }
}

/**
 * Settings are per browser and per user, like the theme and the selected
 * workspace: they are UI preferences, not report data, so no API is involved.
 */
export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(readStoredSettings)

  const update = useCallback((patch) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch }
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { /* Storage may be unavailable. */ }
      return next
    })
  }, [])

  const value = useMemo(() => ({ settings, update }), [settings, update])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings() {
  return useContext(SettingsContext)
}
