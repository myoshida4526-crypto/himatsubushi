import { render } from 'preact'
import { App } from './App.tsx'
import { loadSettings } from './storage/settings.ts'
import './style.css'
import { applyTheme, watchDeviceTheme } from './ui/theme.ts'

applyTheme(loadSettings().theme)
watchDeviceTheme(() => loadSettings().theme)
render(<App />, document.getElementById('app')!)
