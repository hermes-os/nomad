import { useState, useEffect, useCallback } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'nomad:theme'
const SWITCHING_CLASS = 'theme-switching'
const SWITCH_MS = 250

/** Address-bar colour per theme: --color-canvas in css/tokens.css, also in inertia_layout.edge. */
const THEME_COLORS: Record<Theme, string> = { light: '#f4ecdb', dark: '#171714' }

/** The theme to show: an explicit choice wins, otherwise the OS colour scheme. */
export function resolveTheme(stored: string | null | undefined, osPrefersDark: boolean): Theme {
  if (stored === 'dark' || stored === 'light') return stored
  return osPrefersDark ? 'dark' : 'light'
}

function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

function getInitialTheme(): Theme {
  return resolveTheme(readStoredTheme(), prefersDark())
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute('content', THEME_COLORS[theme]))
}

let switchTimer: ReturnType<typeof setTimeout> | undefined

/** Fade every surface together for one switch (html.theme-switching in tokens.css), then stop. */
function switchTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.add(SWITCHING_CLASS)
  applyTheme(theme)
  clearTimeout(switchTimer)
  switchTimer = setTimeout(() => root.classList.remove(SWITCHING_CLASS), SWITCH_MS)
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme)

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    switchTheme(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {}
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'light' ? 'dark' : 'light')
  }, [theme, setTheme])

  // Apply on mount, then follow the OS colour scheme for as long as the user has not chosen.
  useEffect(() => {
    applyTheme(getInitialTheme())
    if (typeof matchMedia !== 'function') return
    const query = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (readStoredTheme()) return
      const next = resolveTheme(null, query.matches)
      setThemeState(next)
      switchTheme(next)
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return { theme, setTheme, toggleTheme }
}
