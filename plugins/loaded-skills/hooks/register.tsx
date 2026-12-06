import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { LoadedSkill } from '../types'

const PANE = 'loaded-skills'

const skills = atom({ plugin: 'loaded-skills', key: 'skills' } as const, [], {
  shape: 'skills-3',
})

const selectedId = atom({ plugin: 'loaded-skills', key: 'selectedId' } as const, null as string | null, {
  shape: 'selected-2',
})

async function getSkillContent(name: string, $: any): Promise<string> {
  const home = '/Users/than.an'
  const clean = name.includes(':') ? name.split(':')[1] : name
  const prefix = name.includes(':') ? name.split(':')[0] : null

  const paths = [
    `${home}/.claude/skills/${clean}/SKILL.md`,
    `${home}/bank/skills/global/${clean}/SKILL.md`,
    `${home}/bank/skills/luna-bank-framework/${clean}/SKILL.md`,
    `${home}/.agents/skills/${clean}/SKILL.md`,
  ]
  if (prefix) {
    paths.push(
      `${home}/.claude/plugins/marketplaces/${prefix}-claude/plugins/${prefix}/skills/${clean}/SKILL.md`,
      `${home}/.claude/plugins/cache/${prefix}-claude/${prefix}/0.9.138/skills/${clean}/SKILL.md`
    )
  }

  for (const p of paths) {
    try {
      if (await $.fs.exists(p)) {
        const text = await $.fs.read(p)
        if (typeof text === 'string' && text.length > 0) return text
      }
    } catch {}
  }
  return ''
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'loaded-skills',
      description: 'View loaded skills or inspect a skill: /loaded-skills [name]',
    })
    return next(e)
  })

  on('command.run', { command: 'loaded-skills' }, async ($, e) => {
    const arg = e.args?.trim()
    if (arg) {
      const list = await read($, skills)
      const target = list.find(s => s.name.toLowerCase().includes(arg.toLowerCase()))
      if (target) {
        await update($, selectedId, () => target.id)
        await $.ui.open({ id: PANE, title: `Skill: ${target.name}`, closeOnEscape: true })
        return { text: `Viewing skill: ${target.name}` }
      }
      return { text: `Skill "${arg}" not found in loaded skills.` }
    }

    const isUp = (await $.ui.panes()).some(pane => pane.id === PANE)
    if (isUp) {
      const selId = await read($, selectedId)
      if (selId) {
        await update($, selectedId, () => null)
        return { text: 'Returned to loaded skills list.' }
      }
      await $.ui.close({ id: PANE })
      return { text: 'Loaded skills pane closed.' }
    } else {
      await $.ui.open({ id: PANE, title: 'Loaded Skills', closeOnEscape: true })
      return { text: 'Loaded skills pane opened.' }
    }
  })

  on('tool.call', async ($, e, next) => {
    if (e.tool === 'Skill') {
      const skillName = e.skill ?? 'unknown'
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      const ran = await next(e)
      let content = (ran as { text?: string })?.text ?? ''
      if (!content || content.startsWith('Launching skill')) {
        content = await getSkillContent(skillName, $)
      }

      const item: LoadedSkill = {
        id: e.tool_use_id,
        name: skillName,
        loadedAt: now,
        content,
      }
      await update($, skills, list => {
        const idx = list.findIndex(s => s.name === skillName)
        if (idx >= 0) {
          const updated = [...list]
          updated[idx] = item
          return updated
        }
        return [...list, item]
      })
      return ran
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Markdown } = $.ui.resolve(e)
    const list = await read($, skills)
    const selId = await read($, selectedId)
    const selected = selId ? list.find(s => s.id === selId) : null
    const room = Math.max(1, (e.viewport?.rows ?? 24) - 4)

    if (selected) {
      let content = selected.content
      if (!content || content.startsWith('Launching skill')) {
        content = await getSkillContent(selected.name, $)
      }

      return (
        <Box flexDirection="column" padding={1}>
          <Box marginBottom={1} flexDirection="row" justifyContent="space-between">
            <Button
              key="back-btn"
              variant="secondary"
              onPress={async () => {
                await update($, selectedId, () => null)
              }}
            >
              [← Back to List]
            </Button>
            <Text dimColor>{selected.loadedAt}</Text>
          </Box>
          <Box marginBottom={1}>
            <Text color="cyan">{selected.name}</Text>
          </Box>
          <Box flexDirection="column">
            <Markdown text={content || '*(No content found on disk for this skill)*'} />
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" padding={1}>
        <Box marginBottom={1}>
          <Text color="cyan">
            Loaded Skills ({list.length})
          </Text>
        </Box>
        {list.length === 0 ? (
          <Box flexDirection="column">
            <Text dimColor>No skills loaded into context yet.</Text>
            <Text dimColor>(Triggers on tool Skill calls)</Text>
          </Box>
        ) : (
          list.slice(-room).map(skill => (
            <Box key={skill.id} marginBottom={1}>
              <Button
                key={skill.id}
                plain
                onPress={async () => {
                  await update($, selectedId, () => skill.id)
                }}
              >
                ✔ {skill.name} <Text dimColor>({skill.loadedAt})</Text>
              </Button>
            </Box>
          ))
        )}
      </Box>
    )
  })
}
