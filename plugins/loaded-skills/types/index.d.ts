export type LoadedSkill = {
  id: string
  name: string
  loadedAt: string
  content?: string
}

declare module 'claude-code' {
  interface PluginState {
    'loaded-skills': {
      skills: Shaped<LoadedSkill[]>
      selectedId: Shaped<string | null>
    }
  }
}
