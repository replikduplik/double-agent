// Draws a status row below any pause notice: the session's role, what is open, how many files are not
// committed, and buttons to save the progress and to switch roles. It only shows and asks.
// The other hooks enforce the roles and work without it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Standing } from '../types'

const standing = atom({ plugin: 'double-agent', key: 'standing' } as const, null)

// Only sent when the user presses the button, so the session can be cleared in the middle of something.
const SAVE_PROMPT = `Save our progress, so a new session that has not seen this conversation can go on after /clear. Change only project/status.md and do not commit.

Write what is unfinished under "## In progress", at the end of the file, as one bullet of at most three lines for each topic: the role it belongs to, what the user decided, what is only proposed, and the next step. For code, also name what is done and what is untested. If that section has older lines, keep only those that are still true.

If nothing is unfinished, remove the section; the next session then starts as the build agent. Otherwise it starts in the role you have now. Then tell the user, in the language of our conversation, in one or two lines what you saved, that they can clear now and in which role the next session starts. If we go on in this session, remove a line once its brief is written or its work is committed.`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  // After /clear the session has a new id; session-start.js has set its role by now.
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

  // The user may have switched the role with their answer, in the middle of the turn.
  on('classic.PostToolUse', async ($, e, next) => {
    const result = await next(e)
    if (e.tool_name === 'AskUserQuestion') await refresh($)
    return result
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

    const row = (
      <Box>
        <Box flexShrink={0}>
          <Text bold>{now.role === 'idea' ? '💡 idea' : '🔨 build'}</Text>
        </Box>
        {/* A narrow window cuts the titles, which come last. */}
        <Text dimColor wrap="truncate-end">
          {now.uncommitted === 0 ? '' : ` · ${now.uncommitted} uncommitted`}
          {describe('brief', now.briefs)}
          {describe('question', now.questions)}{' '}
        </Text>
        {e.props.isWorking ? null : <Button key="save" label="Save progress" onPress={() => save($, now.role)} />}
        {e.props.isWorking ? null : <Text> </Text>}
        {/* Switching in the middle of a turn would block the rest of its writes. */}
        {e.props.isWorking ? null : (
          <Button key="switch" label={`Switch to ${other}`} onPress={() => switchTo($, other)} />
        )}
      </Box>
    )
    if (!now.pause) return row
    return (
      <Box flexDirection="column">
        <Text bold color="yellow" wrap="wrap">{now.pause}</Text>
        {row}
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

  const role = (await readOr($, await roleFile($), 'build')).trim()
  // The startup hook explains how to recover. Do not display a guessed role.
  // Same pattern as ROLE_RECORD in core/role-store.js, which this module cannot import.
  if (!/^(idea|build)(?: (new))?$/.test(role)) return null
  const pause = await pauseNotice($, env.CLAUDE_PLUGIN_DATA)
  return {
    pause,
    role: role.startsWith('idea') ? 'idea' : 'build',
    briefs: openItems(status, 'project/briefs/'),
    questions: openItems(status, 'docs/questions/'),
    uncommitted: pause ? 0 : await countUncommitted($, env.CLAUDE_PROJECT_DIR ?? '.'),
  }
}

// Read the guard's existing per-session marker. No second copy to clear on resume.
async function pauseNotice($: EngineInterface, data: string | undefined): Promise<string | undefined> {
  if (!data) return
  const key = JSON.stringify([await $.session.id(), ''])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  const text = await readOr($, `${data}/roles/paused-${hash}`, '')
  return text.split('\n', 1)[0] || undefined
}

// Also keeps the role for the next session; role-store.js reads the same file.
async function save($: EngineInterface, role: Standing['role']): Promise<void> {
  const env = await $.process.hookEnv()
  await $.fs.write(`${env.CLAUDE_PLUGIN_DATA}/saved/${savedName(env.CLAUDE_PROJECT_DIR ?? '')}`, role)
  await $.prompt.submit({ text: SAVE_PROMPT, consent: 'Pressed "Save progress"' })
}

// 0 outside a git repository. Only the project's own files, also in a subfolder of a repository.
async function countUncommitted($: EngineInterface, cwd: string): Promise<number> {
  try {
    const { exitCode, stdout } = await $.process.run(['git', 'status', '--porcelain', '--', '.'], { cwd })
    return exitCode === 0 ? stdout.split('\n').filter(Boolean).length : 0
  } catch {
    return 0
  }
}

// "new" tells role-from-prompt.js to give the agent its instructions with the next message.
async function switchTo($: EngineInterface, role: Standing['role']): Promise<void> {
  await $.fs.write(await roleFile($), `${role} new`)
  await refresh($)
}

// Same expression as savedName in core/role-store.js, which this module cannot import.
const savedName = (projectDir: string) => encodeURIComponent(projectDir).slice(-200)

// The same file role-store.js uses.
async function roleFile($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `${env.CLAUDE_PLUGIN_DATA}/roles/${await $.session.id()}`
}

// The same lines session-start.js announces: links are read from project/, so
// ./briefs/a.md and ../docs/questions/q.md count as well.
// Same pattern as OPEN_ITEM in core/session-context.js, which this module cannot import.
const OPEN_ITEM = /^\s*- \[ \] \[([^\]]+)\]\(([^)\s]+\.md)\)(.*)$/gm

function openItems(status: string, folder: string): string[] {
  return [...status.matchAll(OPEN_ITEM)]
    .filter(([, , link]) => fromProject(link ?? '').startsWith(folder))
    .map(([, title]) => title ?? '')
}

// Resolves a link as path.posix.join('project', link) does in core/session-context.js: a link
// that climbs above the repository keeps its '..' and so belongs to no folder.
function fromProject(link: string): string {
  const parts: string[] = []
  for (const part of `project/${link}`.split('/')) {
    if (part === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop()
    else if (part === '..') parts.push(part)
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('/')
}

async function readOr<T>($: EngineInterface, file: string, missing: T): Promise<string | T> {
  try {
    return await $.fs.read(file)
  } catch {
    return missing
  }
}
