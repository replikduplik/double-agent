export type Standing = {
  pause?: string
  role: 'idea' | 'build'
  briefs: string[]
  questions: string[]
  uncommitted: number
}

declare module 'claude-code' {
  interface PluginState {
    // null in a project without the double-agent layout: the band stays empty there.
    'double-agent': { standing: Standing | null }
  }
}
