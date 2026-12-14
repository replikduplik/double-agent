// Draws one row above the prompt: the session's role, what is open, and a button to switch roles.
// It only shows and switches. The other hooks enforce the roles and work without it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Standing } from '../types'

const standing = atom({ plugin: 'double-agent', key: 'standing' } as const, null)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  // After /clear the session has a new id, so its role is back to build.
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  // "idea:" or "build:" in the message has changed the role by now.
  on('turn.start', async ($, e, next) => {
    await refresh($)
    return next(e)
  })

  // The turn may have added or closed a brief.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, standing)
    if (now === null || e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const other = now.role === 'idea' ? 'build' : 'idea'

    return (
      <Box>
        <Text bold>{now.role === 'idea' ? '💡 idea' : '🔨 build'}</Text>
        <Text dimColor>
          {describe('brief', now.briefs)}
          {describe('question', now.questions)}{' '}
        </Text>
        {/* Switching in the middle of a turn would block the rest of its writes. */}
        {e.props.isWorking ? null : (
          <Button key="switch" label={`Switch to ${other}`} onPress={() => switchTo($, other)} />
        )}
      </Box>
    )
  })
}

function describe(kind: string, titles: string[]): string {
  if (titles.length === 0) return ''
  if (titles.length === 1) return ` · open ${kind}: ${titles[0]}`
  return ` · ${titles.length} open ${kind}s`
}

async function refresh($: EngineInterface): Promise<void> {
  const now = await look($)
  await update($, standing, () => now)
}

async function look($: EngineInterface): Promise<Standing | null> {
  const env = await $.process.hookEnv()
  const status = await readOr($, `${env.CLAUDE_PROJECT_DIR}/project/status.md`, null)
  if (status === null) return null

  const role = await readOr($, await roleFile($), 'build')
  return {
    role: role.startsWith('idea') ? 'idea' : 'build',
    briefs: openItems(status, 'briefs/'),
    questions: openItems(status, '../docs/questions/'),
  }
}

// "new" tells role-from-prompt.js to give the agent its instructions with the next message.
async function switchTo($: EngineInterface, role: Standing['role']): Promise<void> {
  await $.fs.write(await roleFile($), `${role} new`)
  await refresh($)
}

// The same file role-store.js uses.
async function roleFile($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `${env.CLAUDE_PLUGIN_DATA}/roles/${await $.session.id()}`
}

// The same lines session-start.js announces.
function openItems(status: string, folder: string): string[] {
  return [...status.matchAll(/^\s*- \[ \] \[([^\]]+)\]\(([^)\s]+\.md)\)/gm)]
    .filter(([, , link]) => link?.startsWith(folder))
    .map(([, title]) => title ?? '')
}

async function readOr<T>($: EngineInterface, file: string, missing: T): Promise<string | T> {
  try {
    return await $.fs.read(file)
  } catch {
    return missing
  }
}
