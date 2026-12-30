import type { Snapshot, PreferenceChange, Preferences } from './types/model'

export type UpdateState = {
  enabled: boolean
  configured: boolean
  current: string
  status: 'unconfigured' | 'disabled' | 'idle' | 'checking' | 'current' | 'available' | 'approval' | 'error'
  latest?: string
  checkedAt?: number
  commit?: string
  releaseUrl?: string
  installCommand?: string
}

declare module 'orca' {
  interface PluginRequests {
    'monitor.updates': { input: {action:'read'|'enable'|'disable'|'check'}, output: UpdateState }
    'monitor.configure': { input: PreferenceChange, output: Preferences }
    'monitor.snapshot': { output: Snapshot }
  }
  interface PluginPanelEvents {
    'monitor.invalidate': null
  }
}
